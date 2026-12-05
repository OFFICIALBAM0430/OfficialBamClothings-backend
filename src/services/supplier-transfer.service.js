'use strict';

const crypto = require('crypto');
const { Op, Transaction } = require('sequelize');
const { sequelize } = require('../config/database');
const {
  SupplierPayout,
  SupplierPayoutDestination,
  Supplier,
  Order,
  MerchantRelease,
  Refund
} = require('../models');
const paystack = require('./paystack-transfer.service');
const { enqueueFinancialAudit } = require('./financial-audit-outbox.service');
const {
  settleSupplierPayout,
  releaseSupplierPayoutReservation,
  reverseSupplierPayoutSettlement
} = require('./escrow-ledger.service');

const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const ACTIVE_REFUND_STATUSES = ['INITIATING', 'INITIATION_UNKNOWN', 'PENDING', 'PROCESSING', 'NEEDS_ATTENTION'];
const IN_FLIGHT_STATUSES = ['TRANSFER_INITIATING', 'TRANSFER_UNKNOWN', 'TRANSFER_PENDING', 'TRANSFER_OTP_REQUIRED', 'TRANSFER_FINALIZING'];

const initiateSupplierPayoutTransfer = async ({ payoutId, adminUserId }) => {
  if (String(process.env.PAYSTACK_SUPPLIER_TRANSFERS_ENABLED).toLowerCase() !== 'true') {
    throw fail(503, 'Supplier bank transfers are disabled. Enable PAYSTACK_SUPPLIER_TRANSFERS_ENABLED only after live payout readiness checks.');
  }
  const setup = await sequelize.transaction({
    isolationLevel: Transaction.ISOLATION_LEVELS.SERIALIZABLE
  }, async (transaction) => {
    const payoutSnapshot = await SupplierPayout.findByPk(payoutId, { transaction });
    if (!payoutSnapshot) throw fail(404, 'Supplier payout not found.');
    // Lock the order before the payout, matching the refund workflow's lock order.
    // This avoids payout/order lock inversion during concurrent refund and transfer requests.
    const order = await Order.findByPk(payoutSnapshot.order_id, { transaction, lock: transaction.LOCK.UPDATE });
    const payout = await SupplierPayout.findByPk(payoutId, {
      transaction,
      lock: transaction.LOCK.UPDATE
    });
    if (!payout) throw fail(404, 'Supplier payout not found.');
    if (payout.status !== 'APPROVED_AWAITING_TRANSFER') {
      throw fail(409, 'Only an approved payout awaiting transfer can be initiated. Reconcile an existing transfer instead of retrying it.');
    }
    if (String(payout.approved_by) === String(adminUserId)) {
      throw fail(403, 'The administrator who approved the payout cannot initiate its bank transfer.');
    }

    const supplier = await Supplier.findByPk(payout.supplier_id, { transaction, lock: transaction.LOCK.UPDATE });
    if (!supplier || supplier.status !== 'ACTIVE') throw fail(409, 'Supplier is not active.');
    const destination = await SupplierPayoutDestination.findOne({
      where: {
        supplier_id: supplier.id,
        currency_code: payout.currency_code,
        status: 'ACTIVE'
      },
      transaction,
      lock: transaction.LOCK.UPDATE
    });
    if (!destination) throw fail(409, 'An active verified supplier bank destination is required.');

    const release = await MerchantRelease.findOne({
      where: { order_id: payout.order_id, status: 'RELEASED_TO_PAYABLE' },
      transaction,
      lock: transaction.LOCK.UPDATE
    });
    if (!order || !release || order.fulfilment_status !== 'DELIVERED' ||
        !order.return_window_ends_at || new Date(order.return_window_ends_at).getTime() > Date.now()) {
      throw fail(409, 'Order delivery and the full 48-hour return window must be complete before transfer.');
    }
    const refund = await Refund.findOne({
      where: { order_id: order.id, status: { [Op.in]: [...ACTIVE_REFUND_STATUSES, 'PROCESSED'] } },
      transaction,
      lock: transaction.LOCK.UPDATE
    });
    if (refund) throw fail(409, 'An active or processed customer refund blocks supplier transfer.');
    
    const reference = `obcsp-${payout.id}-${crypto.randomBytes(10).toString('hex')}`;
    await payout.update({
      status: 'TRANSFER_INITIATING',
      transfer_reference: reference,
      transfer_status: 'initiating',
      transfer_initiated_by: adminUserId,
      transfer_initiated_at: new Date(),
      transfer_failure_reason: null
    }, { transaction });

    await enqueueFinancialAudit({ transaction, adminUserId, action: 'SUPPLIER_TRANSFER_INITIATED', entityType: 'SUPPLIER_PAYOUT', entityId: payout.id, metadata: { previous_status: 'APPROVED_AWAITING_TRANSFER', status: 'TRANSFER_INITIATING', currency_code: payout.currency_code } });

    return {
      payoutId: payout.id,
      amountMinor: Number(payout.amount_minor),
      currencyCode: payout.currency_code,
      recipientCode: destination.recipient_code,
      reference,
      orderNumber: order.order_number,
      supplierName: supplier.name
    };
  });

  let providerTransfer;
  try {
    providerTransfer = await paystack.initiateTransfer({
      amountMinor: setup.amountMinor,
      recipientCode: setup.recipientCode,
      reference: setup.reference,
      currency: setup.currencyCode,
      reason: `OfficialBamClothings supplier payout ${setup.payoutId} / ${setup.orderNumber}`
    });
  } catch (error) {
    // A timeout or ambiguous provider response must never trigger a new reference.
    await SupplierPayout.update({
      status: 'TRANSFER_UNKNOWN',
      transfer_status: 'unknown',
      transfer_failure_reason: 'Paystack response was not conclusive. Verify the existing transfer reference before any retry.'
    }, { where: { id: setup.payoutId, status: 'TRANSFER_INITIATING' } });
    throw fail(503, 'Transfer outcome is unknown. The payout remains reserved. Reconcile the same transfer reference; do not initiate another transfer.');
  }

  if (!providerTransfer || String(providerTransfer.reference || '') !== setup.reference ||
      Number(providerTransfer.amount) !== setup.amountMinor ||
      String(providerTransfer.currency || '').toUpperCase() !== setup.currencyCode) {
    await SupplierPayout.update({
      status: 'TRANSFER_UNKNOWN',
      transfer_status: 'unknown',
      transfer_code: providerTransfer.transfer_code || null,
      transfer_provider_id: providerTransfer.id ? String(providerTransfer.id) : null,
      transfer_failure_reason: 'Paystack response did not match the stored transfer amount, currency or reference.'
    }, { where: { id: setup.payoutId, status: 'TRANSFER_INITIATING' } });
    throw fail(502, 'Paystack transfer response could not be matched safely. The payout remains reserved for reconciliation.');
  }

  const providerStatus = String(providerTransfer.status || '').toLowerCase();
  if (providerStatus === 'success') {
    await handleProviderTransferEvent(providerTransfer);
  } else if (['otp', 'pending', 'received'].includes(providerStatus)) {
    const nextStatus = providerStatus === 'otp' ? 'TRANSFER_OTP_REQUIRED' : 'TRANSFER_PENDING';
    await SupplierPayout.update({
      status: nextStatus,
      transfer_status: providerStatus,
      transfer_code: providerTransfer.transfer_code || null,
      transfer_provider_id: providerTransfer.id ? String(providerTransfer.id) : null
    }, { where: { id: setup.payoutId, status: 'TRANSFER_INITIATING' } });
  } else {
    await SupplierPayout.update({
      status: 'TRANSFER_UNKNOWN',
      transfer_status: providerStatus || 'unknown',
      transfer_code: providerTransfer.transfer_code || null,
      transfer_provider_id: providerTransfer.id ? String(providerTransfer.id) : null,
      transfer_failure_reason: 'Paystack returned an unrecognized transfer state. Reconcile before taking further action.'
    }, { where: { id: setup.payoutId, status: 'TRANSFER_INITIATING' } });
  }
  return SupplierPayout.findByPk(setup.payoutId);
};

const finalizeSupplierPayoutTransfer = async ({ payoutId, adminUserId, otp }) => {
  // Claim OTP finalization atomically before calling Paystack. Without this
  // state transition, two administrators could submit the same OTP concurrently.
  const payoutSnapshot = await SupplierPayout.findByPk(payoutId);
  if (!payoutSnapshot) throw fail(404, 'Supplier payout not found.');

  const payout = await sequelize.transaction({
    isolationLevel: Transaction.ISOLATION_LEVELS.SERIALIZABLE
  }, async (transaction) => {
    const order = await Order.findByPk(payoutSnapshot.order_id, {
      transaction,
      lock: transaction.LOCK.UPDATE
    });
    if (!order) throw fail(404, 'Supplier payout order not found.');

    const lockedPayout = await SupplierPayout.findByPk(payoutId, {
      transaction,
      lock: transaction.LOCK.UPDATE
    });
    if (!lockedPayout) throw fail(404, 'Supplier payout not found.');
    if (lockedPayout.status !== 'TRANSFER_OTP_REQUIRED' || !lockedPayout.transfer_code) {
      throw fail(409, 'This payout is not awaiting Paystack OTP finalization.');
    }
    if (String(lockedPayout.transfer_initiated_by) === String(adminUserId)) {
      throw fail(403, 'A different administrator must finalize this transfer.');
    }

    const previousStatus = lockedPayout.status;
    await lockedPayout.update({
      status: 'TRANSFER_FINALIZING',
      transfer_status: 'finalizing'
    }, { transaction });
    await enqueueFinancialAudit({ transaction, adminUserId, action: 'SUPPLIER_TRANSFER_OTP_FINALIZATION_CLAIMED', entityType: 'SUPPLIER_PAYOUT', entityId: lockedPayout.id, metadata: { previous_status: previousStatus, status: 'TRANSFER_FINALIZING' } });
    return lockedPayout;
  });

  let result;
  try {
    result = await paystack.finalizeTransfer({ transferCode: payout.transfer_code, otp });
  } catch {
    await SupplierPayout.update({
      status: 'TRANSFER_UNKNOWN',
      transfer_status: 'unknown',
      transfer_failure_reason: 'OTP finalization response was inconclusive. Verify the existing transfer reference before retrying.'
    }, { where: { id: payout.id, status: 'TRANSFER_FINALIZING' } });
    throw fail(503, 'Transfer finalization outcome is unknown. Reconcile the existing transfer before retrying.');
  }

  if (!result || String(result.reference || '') !== String(payout.transfer_reference) ||
      Number(result.amount) !== Number(payout.amount_minor) ||
      String(result.currency || '').toUpperCase() !== payout.currency_code) {
    await SupplierPayout.update({
      status: 'TRANSFER_UNKNOWN',
      transfer_status: 'unknown',
      transfer_failure_reason: 'Paystack finalization response did not match the stored payout.'
    }, { where: { id: payout.id, status: 'TRANSFER_FINALIZING' } });
    throw fail(502, 'Transfer finalization response could not be matched safely.');
  }

  if (String(result.status).toLowerCase() === 'success') {
    await handleProviderTransferEvent(result);
  } else if (['pending', 'received'].includes(String(result.status).toLowerCase())) {
    await SupplierPayout.update({
      status: 'TRANSFER_PENDING',
      transfer_status: String(result.status).toLowerCase(),
      transfer_code: result.transfer_code || payout.transfer_code
    }, { where: { id: payout.id, status: 'TRANSFER_FINALIZING' } });
  } else {
    await SupplierPayout.update({
      status: 'TRANSFER_UNKNOWN',
      transfer_status: String(result.status || 'unknown').toLowerCase(),
      transfer_failure_reason: 'Paystack returned an inconclusive OTP finalization state. Reconcile the existing transfer.'
    }, { where: { id: payout.id, status: 'TRANSFER_FINALIZING' } });
  }
  return SupplierPayout.findByPk(payout.id);
};

const handleProviderTransferEvent = async (eventData) => {
  const reference = eventData && eventData.reference;
  if (!reference) return { ignored: true };
  return sequelize.transaction({
    isolationLevel: Transaction.ISOLATION_LEVELS.SERIALIZABLE
  }, async (transaction) => {
    // Read the payout's order reference without a row lock, then lock the order
    // before locking the payout. Refund requests/finalization and payout
    // initiation use this same order-first sequence, preventing lock inversion
    // when a Paystack webhook arrives during a refund or release operation.
    const payoutSnapshot = await SupplierPayout.findOne({
      where: { transfer_reference: reference },
      transaction
    });
    if (!payoutSnapshot) return { ignored: true };

    const order = await Order.findByPk(payoutSnapshot.order_id, {
      transaction,
      lock: transaction.LOCK.UPDATE
    });
    if (!order) throw fail(404, 'Supplier payout order not found.');

    const payout = await SupplierPayout.findByPk(payoutSnapshot.id, {
      transaction,
      lock: transaction.LOCK.UPDATE
    });
    if (!payout || payout.transfer_reference !== reference ||
        String(payout.order_id) !== String(order.id)) {
      return { ignored: true, stale: true };
    }
    if (Number(eventData.amount) !== Number(payout.amount_minor) ||
        String(eventData.currency || '').toUpperCase() !== payout.currency_code) {
      throw fail(409, 'Paystack transfer amount or currency does not match the supplier payout.');
    }
    const recipientCode = eventData.recipient && eventData.recipient.recipient_code;
    if (recipientCode) {
      const destination = await SupplierPayoutDestination.findOne({
        where: { supplier_id: payout.supplier_id, recipient_code: recipientCode },
        transaction,
        lock: transaction.LOCK.UPDATE
      });
      if (!destination) throw fail(409, 'Paystack transfer recipient does not match the registered supplier destination.');
    }

    const previousStatus = payout.status;
    const providerStatus = String(eventData.status || '').toLowerCase();
    const terminal = ['PAID', 'TRANSFER_FAILED', 'TRANSFER_REVERSED'];
    if (terminal.includes(payout.status)) {
      const expected = providerStatus === 'success' ? 'PAID'
        : providerStatus === 'failed' ? 'TRANSFER_FAILED'
          : providerStatus === 'reversed' ? 'TRANSFER_REVERSED' : null;
      // Paystack events can arrive out of order. Never let an older
      // non-terminal event downgrade a completed financial state.
      if (!expected) return { ignored: false, payout, stale: true };
      if (expected !== payout.status) {
        if (!(expected === 'TRANSFER_REVERSED' && payout.status === 'PAID')) {
          throw fail(409, 'Conflicting terminal Paystack transfer event requires manual financial review.');
        }
      } else {
        return { ignored: false, payout, duplicate: true };
      }
    }

    const transferFields = {
      transfer_status: providerStatus,
      transfer_code: eventData.transfer_code || payout.transfer_code,
      transfer_provider_id: eventData.id ? String(eventData.id) : payout.transfer_provider_id
    };

    if (providerStatus === 'success') {
      await settleSupplierPayout({
        payoutId: String(payout.id),
        amountMinor: Number(payout.amount_minor),
        currencyCode: payout.currency_code
      }, { transaction });
      await payout.update({
        ...transferFields,
        status: 'PAID',
        transfer_completed_at: new Date(),
        transfer_failure_reason: null
      }, { transaction });
    } else if (providerStatus === 'failed') {
      await releaseSupplierPayoutReservation({
        payoutId: String(payout.id),
        amountMinor: Number(payout.amount_minor),
        currencyCode: payout.currency_code
      }, { transaction });
      await payout.update({
        ...transferFields,
        status: 'TRANSFER_FAILED',
        transfer_failure_reason: String(eventData.reason || 'Paystack reported that the transfer failed.').slice(0, 1000),
        transfer_completed_at: new Date()
      }, { transaction });
    } else if (providerStatus === 'reversed') {
      if (payout.status === 'PAID') {
        await reverseSupplierPayoutSettlement({
          payoutId: String(payout.id),
          amountMinor: Number(payout.amount_minor),
          currencyCode: payout.currency_code
        }, { transaction });
      }
      await releaseSupplierPayoutReservation({
        payoutId: String(payout.id),
        amountMinor: Number(payout.amount_minor),
        currencyCode: payout.currency_code
      }, { transaction });
      await payout.update({
        ...transferFields,
        status: 'TRANSFER_REVERSED',
        transfer_failure_reason: String(eventData.reason || 'Paystack reversed the transfer.').slice(0, 1000),
        transfer_completed_at: new Date()
      }, { transaction });
    } else if (['pending', 'otp', 'received'].includes(providerStatus)) {
      await payout.update({
        ...transferFields,
        status: providerStatus === 'otp' ? 'TRANSFER_OTP_REQUIRED' : 'TRANSFER_PENDING'
      }, { transaction });
    } else {
      throw fail(409, 'Unrecognized Paystack transfer status. Manual reconciliation is required.');
    }
    await enqueueFinancialAudit({ transaction, adminUserId: payout.transfer_initiated_by, action: providerStatus === 'success' ? 'SUPPLIER_TRANSFER_PAID' : providerStatus === 'failed' ? 'SUPPLIER_TRANSFER_FAILED' : providerStatus === 'reversed' ? 'SUPPLIER_TRANSFER_REVERSED' : 'SUPPLIER_TRANSFER_STATUS_UPDATED', entityType: 'SUPPLIER_PAYOUT', entityId: payout.id, outcome: ['success', 'failed', 'reversed'].includes(providerStatus) ? 'SUCCESS' : 'INFO', metadata: { previous_status: previousStatus, status: payout.status, provider_status: providerStatus } });
    return { ignored: false, payout };
  });
};

const reconcileSupplierPayoutTransfer = async ({ payoutId }) => {
  const payout = await SupplierPayout.findByPk(payoutId);
  if (!payout) throw fail(404, 'Supplier payout not found.');
  if (!payout.transfer_reference || !IN_FLIGHT_STATUSES.includes(payout.status)) {
    throw fail(409, 'Only an initiated or uncertain supplier transfer can be reconciled.');
  }
  let result;
  try {
    result = await paystack.verifyTransfer({ reference: payout.transfer_reference });
  } catch {
    throw fail(503, 'Paystack transfer status could not be verified. Keep the payout reserved and try reconciliation later.');
  }
  if (!result || String(result.reference || '') !== String(payout.transfer_reference) ||
      Number(result.amount) !== Number(payout.amount_minor) ||
      String(result.currency || '').toUpperCase() !== payout.currency_code) {
    throw fail(409, 'Paystack transfer verification details do not match this payout.');
  }
  return handleProviderTransferEvent(result);
};

module.exports = {
  initiateSupplierPayoutTransfer,
  finalizeSupplierPayoutTransfer,
  handleProviderTransferEvent,
  reconcileSupplierPayoutTransfer
};
