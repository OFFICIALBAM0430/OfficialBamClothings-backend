'use strict';

const crypto = require('crypto');
const { Op, Transaction } = require('sequelize');
const { sequelize } = require('../config/database');
const { User, Order, Payment, Refund, MerchantRelease, LedgerTransaction, RefundReconciliationEvent, SupplierPayout } = require('../models');
const { refundFromEscrow, refundFromMerchantPayable } = require('./escrow-ledger.service');
const { cancelUnsentSupplierPayoutsForRefund } = require('./supplier-payout.service');
const { enqueueNotification } = require('./notification-outbox.service');
const { enqueueFinancialAudit } = require('./financial-audit-outbox.service');

const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const activeStatuses = ['INITIATING', 'INITIATION_UNKNOWN', 'PENDING', 'PROCESSING', 'NEEDS_ATTENTION'];
const terminalStatuses = ['PROCESSED', 'FAILED', 'INITIATION_FAILED'];

const paystackRequest = async (path, options = {}) => {
  if (!process.env.PAYSTACK_SECRET_KEY) {
    const error = fail(503, 'Paystack is not configured on the server.');
    error.providerNotCalled = true;
    throw error;
  }
  const response = await fetch(`https://api.paystack.co${path}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${process.env.PAYSTACK_SECRET_KEY}`,
      'Content-Type': 'application/json',
      ...(options.headers || {})
    },
    signal: AbortSignal.timeout(20000)
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || payload.status !== true) {
    const error = fail(502, 'Paystack could not process the refund request. Check the refund status before retrying.');
    error.providerStatus = response.status;
    error.providerMessage = payload.message || null;
    throw error;
  }
  return payload.data;
};

const mapProviderStatus = (status) => {
  const normalized = String(status || '').toLowerCase().replace(/_/g, '-');
  if (normalized === 'processed') return 'PROCESSED';
  if (normalized === 'failed') return 'FAILED';
  if (normalized === 'needs-attention') return 'NEEDS_ATTENTION';
  if (normalized === 'processing') return 'PROCESSING';
  if (normalized === 'pending') return 'PENDING';
  return 'PENDING';
};

const requestRefund = async ({ orderId, amountMinor, reason, adminUserId }) => {
  const setup = await sequelize.transaction({
    isolationLevel: Transaction.ISOLATION_LEVELS.SERIALIZABLE
  }, async (transaction) => {
    const order = await Order.findByPk(orderId, { transaction, lock: transaction.LOCK.UPDATE });
    if (!order) throw fail(404, 'Order not found.');
    const supplierTransferInProgressOrPaid = await SupplierPayout.findOne({
      where: {
        order_id: order.id,
        status: { [Op.in]: ['TRANSFER_INITIATING', 'TRANSFER_UNKNOWN', 'TRANSFER_PENDING', 'TRANSFER_OTP_REQUIRED', 'TRANSFER_FINALIZING', 'PAID'] }
      },
      transaction,
      lock: transaction.LOCK.UPDATE
    });
    if (supplierTransferInProgressOrPaid) {
      throw fail(409, 'A supplier bank transfer is already in progress or completed for this order. Refund requires manual financial review before proceeding.');
    }
    const releasedFunds = await MerchantRelease.findOne({ where: { order_id: order.id }, transaction, lock: transaction.LOCK.UPDATE });
    const payment = await Payment.findOne({
      where: { order_id: order.id, provider: 'PAYSTACK', status: 'SUCCESS' },
      order: [['verified_at', 'DESC']],
      transaction,
      lock: transaction.LOCK.UPDATE
    });
    if (!payment || !payment.provider_reference) throw fail(409, 'There is no successful Paystack payment to refund.');
    const refunds = await Refund.findAll({
      where: { payment_id: payment.id, status: { [Op.notIn]: terminalStatuses } },
      transaction,
      lock: transaction.LOCK.UPDATE
    });
    const alreadyReserved = refunds.reduce((sum, item) => sum + Number(item.amount_minor), 0);
    const completed = await Refund.findAll({
      where: { payment_id: payment.id, status: 'PROCESSED' },
      transaction
    });
    const alreadyCompleted = completed.reduce((sum, item) => sum + Number(item.amount_minor), 0);
    const remaining = Number(payment.amount_minor) - alreadyReserved - alreadyCompleted;
    if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0 || amountMinor > remaining) {
      throw fail(409, `Refund amount exceeds the remaining refundable amount of ${Math.max(0, remaining)} minor units.`);
    }
    const refund = await Refund.create({
      order_id: order.id,
      payment_id: payment.id,
      amount_minor: amountMinor,
      currency_code: payment.currency_code,
      reason: reason.trim(),
      status: 'INITIATING',
      provider_reference: `OBC-RF-${order.id}-${crypto.randomBytes(12).toString('hex')}`,
      requested_by: adminUserId
    }, { transaction });
    await enqueueFinancialAudit({
      transaction,
      adminUserId,
      action: 'REFUND_REQUEST_CREATED',
      entityType: 'REFUND',
      entityId: refund.id,
      metadata: { status: refund.status, amount_minor: refund.amount_minor, currency_code: refund.currency_code }
    });
    await enqueueNotification({
      transaction,
      userId: order.user_id,
      type: 'REFUND_REQUESTED',
      title: 'Refund request received',
      message: `Your refund request for order ${order.order_number} has been received and is being processed.`,
      data: { order_id: String(order.id), order_number: order.order_number, refund_id: String(refund.id) },
      dedupeKey: `refund-requested:${refund.id}`
    });
    return { order, payment, refund };
  });

  let providerStatusFromPaystack = null;
  try {
    const providerRefund = await paystackRequest('/refund', {
      method: 'POST',
      body: JSON.stringify({
        transaction: setup.payment.provider_reference,
        amount: setup.refund.amount_minor,
        currency: setup.refund.currency_code,
        customer_note: setup.refund.reason,
        merchant_note: `OfficialBamClothings refund for ${setup.order.order_number}`,
        reference: setup.refund.provider_reference
      })
    });
    providerStatusFromPaystack = providerRefund.status || null;
    const status = mapProviderStatus(providerRefund.status);
    // Keep a processed provider response in an active local state until its
    // escrow ledger reversal commits. This prevents the release worker from
    // treating the refund as settled before the ledger has been updated.
    await setup.refund.update({
      status: status === 'PROCESSED' ? 'PROCESSING' : status,
      provider_status: providerRefund.status || status,
      provider_refund_id: providerRefund.id ? String(providerRefund.id) : null
    });
    if (status === 'PROCESSED') {
      await finalizeProcessedRefund(setup.refund.id);
    } else if (activeStatuses.includes(status)) {
      const currentOrder = await Order.findByPk(setup.order.id);
      if (currentOrder && !['REFUNDED', 'PARTIALLY_REFUNDED'].includes(currentOrder.payment_status)) {
        await currentOrder.update({ payment_status: 'REFUND_PENDING' });
      }
    }
    return await Refund.findByPk(setup.refund.id);
  } catch (error) {
    // A network timeout can occur after Paystack accepted the request. Keep the
    // amount reserved and require reconciliation; never blindly submit it again.
    const providerConfirmedProcessed = String(providerStatusFromPaystack || '').toLowerCase() === 'processed';
    const providerResponseIsAmbiguous = !error.providerNotCalled && (
      !Number.isInteger(error.providerStatus) ||
      error.providerStatus === 408 ||
      error.providerStatus === 409 ||
      error.providerStatus >= 500
    );
    const status = providerConfirmedProcessed
      ? 'PROCESSING'
      : error.providerNotCalled
        ? 'INITIATION_FAILED'
        : providerResponseIsAmbiguous
          ? 'INITIATION_UNKNOWN'
          : 'INITIATION_FAILED';
    await setup.refund.update({
      status,
      provider_status: providerConfirmedProcessed
        ? providerStatusFromPaystack
        : providerResponseIsAmbiguous
          ? `UNKNOWN_${error.providerStatus || 'NETWORK'}`
          : status
    });
    throw error;
  }
};

const finalizeProcessedRefund = async (refundId) => {
  const finalized = await sequelize.transaction({
    isolationLevel: Transaction.ISOLATION_LEVELS.SERIALIZABLE
  }, async (transaction) => {
    // Read the immutable order reference first, then lock order before refund.
    // Refund requests and supplier transfers use this same order-first lock order.
    const refundSnapshot = await Refund.findByPk(refundId, { transaction });
    if (!refundSnapshot) throw fail(404, 'Refund record not found.');

    const order = await Order.findByPk(refundSnapshot.order_id, {
      transaction,
      lock: transaction.LOCK.UPDATE
    });
    if (!order) throw fail(404, 'Refund order not found.');

    const lockedRefund = await Refund.findByPk(refundId, {
      transaction,
      lock: transaction.LOCK.UPDATE
    });
    if (!lockedRefund) throw fail(404, 'Refund record not found.');
    if (String(lockedRefund.order_id) !== String(order.id)) {
      throw fail(409, 'Refund order reference changed during finalization. Manual review is required.');
    }
    if (lockedRefund.status === 'PROCESSED' && lockedRefund.completed_at) return lockedRefund;

    const releasedFunds = await MerchantRelease.findOne({
      where: { order_id: order.id },
      transaction,
      lock: transaction.LOCK.UPDATE
    });

    if (releasedFunds) {
      // An approved payout remains an internal reservation until a transfer is sent.
      // Return unsent reservations before debiting merchant payable for the refund.
      await cancelUnsentSupplierPayoutsForRefund({ orderId: order.id }, { transaction });
      await refundFromMerchantPayable({
        refundId: lockedRefund.id,
        amountMinor: Number(lockedRefund.amount_minor),
        currencyCode: lockedRefund.currency_code
      }, { transaction });
    } else {
      await refundFromEscrow({
        refundId: lockedRefund.id,
        amountMinor: Number(lockedRefund.amount_minor),
        currencyCode: lockedRefund.currency_code
      }, { transaction });
    }

    await lockedRefund.update({
      status: 'PROCESSED',
      provider_status: 'processed',
      processed_at: new Date(),
      completed_at: new Date()
    }, { transaction });

    const paymentRefunds = await Refund.findAll({
      where: { payment_id: lockedRefund.payment_id, status: 'PROCESSED' },
      transaction,
      lock: transaction.LOCK.UPDATE
    });
    const totalRefunded = paymentRefunds.reduce((sum, item) =>
      sum + Number(item.amount_minor), 0
    ) + (paymentRefunds.some((item) => String(item.id) === String(lockedRefund.id))
      ? 0
      : Number(lockedRefund.amount_minor));
    const payment = await Payment.findByPk(lockedRefund.payment_id, { transaction });
    const fullRefund = totalRefunded >= Number(payment.amount_minor);
    await order.update({
      payment_status: fullRefund ? 'REFUNDED' : 'PARTIALLY_REFUNDED',
      order_status: fullRefund ? 'REFUNDED' : 'PARTIALLY_REFUNDED'
    }, { transaction });
    await enqueueNotification({
      transaction,
      userId: order.user_id,
      type: 'REFUND_PROCESSED',
      title: 'Refund processed',
      message: `Your refund for order ${order.order_number} has been processed.`,
      data: { order_id: String(order.id), order_number: order.order_number, refund_id: String(lockedRefund.id) },
      dedupeKey: `refund-processed:${lockedRefund.id}`
    });
    return lockedRefund;
  });

  return finalized;
};

const retryPendingRefundFinalizations = async ({ limit = 25 } = {}) => {
  const candidates = await Refund.findAll({
    attributes: ['id'],
    where: {
      status: 'PROCESSING',
      provider_status: 'processed'
    },
    order: [['updated_at', 'ASC']],
    limit: Math.min(Math.max(Number(limit) || 25, 1), 100)
  });

  const summary = { examined: candidates.length, finalized: 0, failed: 0 };
  for (const candidate of candidates) {
    try {
      const finalized = await finalizeProcessedRefund(candidate.id);
      if (finalized && finalized.status === 'PROCESSED' && finalized.completed_at) {
        summary.finalized += 1;
      } else {
        summary.failed += 1;
      }
    } catch (error) {
      summary.failed += 1;
      console.error(`Refund finalization retry failed for refund ${candidate.id}:`, error.message);
    }
  }
  return summary;
};

const handleProviderRefundEvent = async (eventData) => {
  const reference = eventData.refund_reference || eventData.reference;
  const transactionReference = eventData.transaction_reference;
  let refund = reference
    ? await Refund.findOne({ where: { provider_reference: reference } })
    : null;
  if (!refund && transactionReference) {
    const payment = await Payment.findOne({ where: { provider: 'PAYSTACK', provider_reference: transactionReference } });
    if (payment) {
      const amount = Number(eventData.amount);
      const candidates = await Refund.findAll({
        where: {
          payment_id: payment.id,
          amount_minor: amount,
          status: { [Op.in]: activeStatuses }
        },
        order: [['created_at', 'ASC']]
      });
      // Without a refund reference, do not guess when multiple partial refunds
      // have the same amount. Leave the event for manual reconciliation.
      if (candidates.length === 1) refund = candidates[0];
    }
  }
  if (!refund) return { ignored: true };
  if (Number(eventData.amount) !== Number(refund.amount_minor) ||
      String(eventData.currency || '').toUpperCase() !== refund.currency_code) {
    throw fail(409, 'Paystack refund webhook amount or currency does not match the stored refund.');
  }

  const status = mapProviderStatus(eventData.status);
  const transition = await sequelize.transaction({
    isolationLevel: Transaction.ISOLATION_LEVELS.SERIALIZABLE
  }, async (transaction) => {
    // Serialize every event for this order/refund using the same lock order
    // as refund requests and supplier transfers: order first, refund second.
    const snapshot = await Refund.findByPk(refund.id, { transaction });
    if (!snapshot) return { ignored: true };
    const order = await Order.findByPk(snapshot.order_id, {
      transaction,
      lock: transaction.LOCK.UPDATE
    });
    if (!order) throw fail(404, 'Refund order not found.');
    const lockedRefund = await Refund.findByPk(refund.id, {
      transaction,
      lock: transaction.LOCK.UPDATE
    });
    if (!lockedRefund) return { ignored: true };

    // A processed provider status in PROCESSING means Paystack has confirmed
    // success but local ledger finalization has not committed yet. Older
    // pending/failed events must not overwrite that state.
    const providerAlreadyProcessed =
      String(lockedRefund.provider_status || '').toLowerCase() === 'processed';
    if ((lockedRefund.status === 'PROCESSED' && status !== 'PROCESSED') ||
        (providerAlreadyProcessed && status !== 'PROCESSED')) {
      return { ignored: false, refund: lockedRefund, stale: true };
    }

    if (lockedRefund.status === 'PROCESSED' && status === 'PROCESSED' && lockedRefund.completed_at) {
      return { ignored: false, refund: lockedRefund, duplicate: true };
    }

    // A terminal failure can only be corrected by an explicit processed event.
    if (lockedRefund.status === 'FAILED' && status !== 'PROCESSED' && status !== 'FAILED') {
      return { ignored: false, refund: lockedRefund, stale: true };
    }

    await lockedRefund.update({
      status: status === 'PROCESSED' ? 'PROCESSING' : status,
      provider_status: eventData.status || status,
      provider_refund_id: eventData.id ? String(eventData.id) : lockedRefund.provider_refund_id
    }, { transaction });

    if (status === 'FAILED') {
      const [processedRows, pendingRows] = await Promise.all([
        Refund.findAll({
          where: { payment_id: lockedRefund.payment_id, status: 'PROCESSED' },
          transaction
        }),
        Refund.findAll({
          where: { payment_id: lockedRefund.payment_id, status: { [Op.in]: activeStatuses } },
          transaction
        })
      ]);
      const processedAmount = processedRows.reduce((sum, row) => sum + Number(row.amount_minor), 0);
      const payment = await Payment.findByPk(lockedRefund.payment_id, { transaction });
      const fullyRefunded = payment && processedAmount >= Number(payment.amount_minor);
      const hasPending = pendingRows.some((row) => String(row.id) !== String(lockedRefund.id));
      const nextStatus = fullyRefunded ? 'REFUNDED' : hasPending ? 'REFUND_PENDING' : processedAmount > 0 ? 'PARTIALLY_REFUNDED' : 'PAID';
      await order.update({
        payment_status: nextStatus,
        order_status: fullyRefunded ? 'REFUNDED' : processedAmount > 0 ? 'PARTIALLY_REFUNDED' : 'CONFIRMED'
      }, { transaction });
      await enqueueNotification({
        transaction,
        userId: order.user_id,
        type: 'REFUND_FAILED',
        title: 'Refund could not be completed',
        message: `Your refund request for order ${order.order_number} could not be completed. Please contact support if you need assistance.`,
        data: { order_id: String(order.id), order_number: order.order_number, refund_id: String(lockedRefund.id) },
        dedupeKey: `refund-failed:${lockedRefund.id}`
      });
    } else if (['PENDING', 'PROCESSING', 'NEEDS_ATTENTION'].includes(status)) {
      if (!['REFUNDED', 'PARTIALLY_REFUNDED'].includes(order.payment_status)) {
        await order.update({ payment_status: 'REFUND_PENDING' }, { transaction });
      }
    }

    return { ignored: false, refund: lockedRefund };
  });

  if (transition.ignored || transition.stale || transition.duplicate) return transition;
  if (status === 'PROCESSED') await finalizeProcessedRefund(refund.id);
  return { ...transition, refund: await Refund.findByPk(refund.id) || transition.refund };
};

const listOrderRefunds = async ({ orderId, userId, isAdmin = false }) => {
  const order = await Order.findByPk(orderId);
  if (!order) throw fail(404, 'Order not found.');
  if (!isAdmin && String(order.user_id) !== String(userId)) throw fail(404, 'Order not found.');
  return Refund.findAll({
    where: { order_id: order.id },
    attributes: ['id', 'amount_minor', 'currency_code', 'reason', 'status', 'provider_status', 'created_at', 'processed_at', 'completed_at'],
    order: [['created_at', 'DESC']]
  });
};

const reconcileRefund = async ({ refundId }) => {
  const refund = await Refund.findByPk(refundId);
  if (!refund) throw fail(404, 'Refund not found.');
  if (!refund.provider_refund_id && !refund.provider_reference) throw fail(409, 'This refund has no Paystack reference to reconcile.');
  const query = new URLSearchParams({ reference: refund.provider_reference });
  const list = await paystackRequest(`/refund?${query.toString()}`, { method: 'GET' });
  const match = Array.isArray(list) ? list.find((item) =>
    String(item.reference || item.refund_reference || '') === refund.provider_reference
  ) : null;
  if (!match) throw fail(404, 'Paystack has not returned this refund reference yet. Do not create a duplicate refund.');
  return handleProviderRefundEvent({
    refund_reference: refund.provider_reference,
    transaction_reference: match.transaction_reference || match.transaction && match.transaction.reference,
    amount: match.amount,
    currency: match.currency,
    status: match.status,
    id: match.id
  });
};


const listAdminRefundExceptions = async ({ limit = 25, offset = 0 } = {}) => {
  const { count, rows } = await Refund.findAndCountAll({
    where: { status: { [Op.in]: activeStatuses } },
    include: [
      { model: Order, as: 'order', attributes: ['id', 'order_number', 'payment_status', 'order_status'] },
      { model: Payment, as: 'payment', attributes: ['id', 'provider_reference', 'status'] }
    ],
    order: [['updated_at', 'ASC']],
    limit,
    offset,
    distinct: true
  });

  const data = await Promise.all(rows.map(async (refund) => {
    const journal = await LedgerTransaction.findOne({
      where: {
        reference_type: { [Op.in]: ['ORDER_REFUND', 'POST_RELEASE_REFUND'] },
        reference_id: String(refund.id)
      },
      attributes: ['id', 'reference_type', 'status', 'created_at']
    });
    const providerProcessed = String(refund.provider_status || '').toLowerCase() === 'processed';
    const exceptionType = journal
      ? 'REFUND_FINALIZATION_PENDING'
      : providerProcessed
        ? 'LEDGER_REVERSAL_PENDING'
        : 'PROVIDER_RECONCILIATION_REQUIRED';
    return {
      id: refund.id,
      order: refund.order,
      payment: refund.payment,
      amount_minor: refund.amount_minor,
      currency_code: refund.currency_code,
      reason: refund.reason,
      status: refund.status,
      provider_reference: refund.provider_reference,
      provider_refund_id: refund.provider_refund_id,
      provider_status: refund.provider_status,
      exception_type: exceptionType,
      ledger_journal: journal,
      updated_at: refund.updated_at
    };
  }));

  return { total: count, limit, offset, data };
};

const reconcileRefundAsAdmin = async ({ refundId, adminUserId }) => {
  const existingRefund = await Refund.findByPk(refundId);
  if (!existingRefund) throw fail(404, 'Refund not found.');
  try {
    const result = await reconcileRefund({ refundId });
    const latestRefund = await Refund.findByPk(refundId);
    await RefundReconciliationEvent.create({
      refund_id: refundId,
      admin_user_id: adminUserId,
      action: 'RECONCILE',
      outcome: latestRefund && latestRefund.status === 'PROCESSED' && latestRefund.completed_at ? 'RESOLVED' : 'PENDING',
      provider_status: latestRefund ? latestRefund.provider_status : null,
      details: result && result.ignored
        ? 'Paystack reconciliation returned no matching local refund; manual investigation is required.'
        : latestRefund && latestRefund.status === 'PROCESSED' && latestRefund.completed_at
          ? 'Paystack confirmed the refund and the matching ledger reversal was posted.'
          : 'Paystack status was checked, but the refund is not fully resolved yet.'
    });
    return { ...result, refund: latestRefund || (result && result.refund) };
  } catch (error) {
    const latestRefund = await Refund.findByPk(refundId);
    const providerConfirmedProcessed = String(latestRefund && latestRefund.provider_status || '').toLowerCase() === 'processed';
    await RefundReconciliationEvent.create({
      refund_id: refundId,
      admin_user_id: adminUserId,
      action: 'RECONCILE',
      outcome: providerConfirmedProcessed ? 'PENDING' : 'FAILED',
      provider_status: latestRefund ? latestRefund.provider_status : existingRefund.provider_status,
      details: providerConfirmedProcessed
        ? 'Paystack confirms the refund as processed, but local ledger finalization remains pending and requires attention.'
        : String(error.message || 'Reconciliation failed').slice(0, 2000)
    });
    throw error;
  }
};


const retryRefundWithCustomerDetails = async ({ refundId, adminUserId, accountDetails }) => {
  const refund = await Refund.findByPk(refundId);
  if (!refund) throw fail(404, 'Refund not found.');
  if (String(refund.provider_status || '').toLowerCase() !== 'needs-attention' &&
      refund.status !== 'NEEDS_ATTENTION') {
    throw fail(409, 'Paystack only allows customer bank-detail retry when the refund status is needs-attention.');
  }
  if (!refund.provider_refund_id || !/^\\d+$/.test(String(refund.provider_refund_id))) {
    throw fail(409, 'The Paystack refund ID is missing. Reconcile the refund before retrying it.');
  }
  if (!accountDetails || String(accountDetails.currency || '').toUpperCase() !== refund.currency_code) {
    throw fail(400, 'The customer bank account currency must match the original payment currency.');
  }

  try {
    const providerRefund = await paystackRequest(
      `/refund/retry_with_customer_details/${encodeURIComponent(refund.provider_refund_id)}`,
      {
        method: 'POST',
        body: JSON.stringify({
          refund_account_details: {
            currency: refund.currency_code,
            account_number: accountDetails.account_number,
            bank_id: String(accountDetails.bank_id)
          }
        })
      }
    );
    const result = await handleProviderRefundEvent({
      refund_reference: refund.provider_reference,
      amount: providerRefund.amount,
      currency: providerRefund.currency,
      status: providerRefund.status,
      id: providerRefund.id
    });
    const latestRefund = await Refund.findByPk(refundId);
    const resolved = latestRefund && latestRefund.status === 'PROCESSED' && latestRefund.completed_at;
    await RefundReconciliationEvent.create({
      refund_id: refundId,
      admin_user_id: adminUserId,
      action: 'RETRY_WITH_CUSTOMER_DETAILS',
      outcome: resolved ? 'RESOLVED' : latestRefund && latestRefund.status === 'FAILED' ? 'FAILED' : 'PENDING',
      provider_status: latestRefund ? latestRefund.provider_status : null,
      details: resolved
        ? 'Paystack accepted the customer-detail retry and the refund ledger finalization completed.'
        : latestRefund && latestRefund.status === 'FAILED'
          ? 'Paystack reported that the retried refund failed.'
          : 'Paystack accepted the customer-detail retry; the refund is still awaiting final processing.'
    });
    return { ...result, refund: latestRefund || result.refund };
  } catch (error) {
    const latestRefund = await Refund.findByPk(refundId);
    const providerConfirmedProcessed = String(latestRefund && latestRefund.provider_status || '').toLowerCase() === 'processed';
    await RefundReconciliationEvent.create({
      refund_id: refundId,
      admin_user_id: adminUserId,
      action: 'RETRY_WITH_CUSTOMER_DETAILS',
      outcome: providerConfirmedProcessed ? 'PENDING' : 'FAILED',
      provider_status: latestRefund ? latestRefund.provider_status : refund.provider_status,
      details: providerConfirmedProcessed
        ? 'Paystack confirms the refund as processed, but local ledger finalization remains pending. Bank details were not stored in the application audit log.'
        : 'Customer-detail retry did not complete. Bank details were not stored in the application audit log.'
    });
    throw error;
  }
};

const listRefundReconciliationEvents = async ({ refundId, limit = 20 }) => {
  return RefundReconciliationEvent.findAll({
    where: { refund_id: refundId },
    attributes: ['id', 'refund_id', 'admin_user_id', 'action', 'outcome', 'provider_status', 'details', 'created_at'],
    include: [{ model: User, as: 'admin', attributes: ['id', 'first_name', 'last_name', 'email'] }],
    order: [['created_at', 'DESC']],
    limit
  });
};

module.exports = { requestRefund, handleProviderRefundEvent, reconcileRefund, retryPendingRefundFinalizations, listOrderRefunds, listAdminRefundExceptions, reconcileRefundAsAdmin, retryRefundWithCustomerDetails, listRefundReconciliationEvents };