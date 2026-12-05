'use strict';

const crypto = require('crypto');
const { Op, Transaction } = require('sequelize');
const { sequelize } = require('../config/database');
const { Order, OrderItem, Payment, Refund, MerchantRelease, Supplier, SupplierPayout, SupplierPayoutDestination, User } = require('../models');
const { reserveSupplierPayout, releaseSupplierPayoutReservation } = require('./escrow-ledger.service');
const { enqueueFinancialAudit } = require('./financial-audit-outbox.service');

const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const ACTIVE_REFUND_STATUSES = ['INITIATING', 'INITIATION_UNKNOWN', 'PENDING', 'PROCESSING', 'NEEDS_ATTENTION'];

const assertOrderPayoutEligibility = async (order, transaction) => {
  const now = new Date();
  if (!order || ['REFUND_PENDING', 'PARTIALLY_REFUNDED', 'REFUNDED'].includes(order.payment_status) ||
      order.order_status === 'REFUNDED' || order.fulfilment_status !== 'DELIVERED' || !order.return_window_ends_at ||
      new Date(order.return_window_ends_at).getTime() > now.getTime()) {
    throw fail(409, 'Supplier payouts are only eligible after delivery and the full 48-hour return window.');
  }
  const release = await MerchantRelease.findOne({
    where: { order_id: order.id },
    transaction,
    lock: transaction.LOCK.UPDATE
  });
  if (!release || release.status !== 'RELEASED_TO_PAYABLE') {
    throw fail(409, 'The order has not been released to merchant payable.');
  }
  const activeRefund = await Refund.findOne({
    where: { order_id: order.id, status: { [Op.in]: [...ACTIVE_REFUND_STATUSES, 'PROCESSED'] } },
    transaction,
    lock: transaction.LOCK.UPDATE
  });
  if (activeRefund) throw fail(409, 'An active or previously processed refund blocks supplier payout approval pending manual financial review.');
  const successfulPayments = await Payment.findAll({
    where: { order_id: order.id, provider: 'PAYSTACK', status: 'SUCCESS' },
    transaction,
    lock: transaction.LOCK.UPDATE
  });
  if (!successfulPayments.length || successfulPayments.some((payment) => payment.currency_code !== order.currency_code)) {
    throw fail(409, 'A successful Paystack payment in the order currency is required.');
  }
  return release;
};

const createSupplierPayoutRequest = async ({ orderId, supplierId, adminUserId }) => {
  return sequelize.transaction({
    isolationLevel: Transaction.ISOLATION_LEVELS.SERIALIZABLE
  }, async (transaction) => {
    const order = await Order.findByPk(orderId, { transaction, lock: transaction.LOCK.UPDATE });
    const release = await assertOrderPayoutEligibility(order, transaction);
    const supplier = await Supplier.findByPk(supplierId, { transaction, lock: transaction.LOCK.UPDATE });
    if (!supplier || supplier.status !== 'ACTIVE') throw fail(409, 'Supplier must be active before a payout can be requested.');

    const existing = await SupplierPayout.findOne({
      where: { order_id: order.id, supplier_id: supplier.id },
      transaction,
      lock: transaction.LOCK.UPDATE
    });
    if (existing) throw fail(409, 'A supplier payout request already exists for this order and supplier.');

    const allSupplierItems = await OrderItem.findAll({
      where: { order_id: order.id, supplier_id: { [Op.ne]: null } },
      transaction,
      lock: transaction.LOCK.UPDATE
    });
    if (!allSupplierItems.length) throw fail(409, 'This order has no supplier-fulfilled items.');

    let totalSupplierCost = 0;
    let supplierAmount = 0;
    for (const item of allSupplierItems) {
      const amount = Number(item.supplier_cost_minor);
      if (!Number.isSafeInteger(amount) || amount <= 0 ||
          item.supplier_currency_code !== order.currency_code) {
        throw fail(409, 'Supplier cost snapshots are missing or use a different currency. This order requires manual cost review.');
      }
      const quantity = Number(item.quantity);
      if (!Number.isSafeInteger(quantity) || quantity <= 0) throw fail(409, 'Supplier order item quantity is invalid.');
      const lineCost = amount * quantity;
      if (!Number.isSafeInteger(lineCost)) throw fail(409, 'Supplier payout amount exceeds the supported safe integer range.');
      totalSupplierCost += lineCost;
      if (String(item.supplier_id) === String(supplier.id)) supplierAmount += lineCost;
    }
    if (!Number.isSafeInteger(totalSupplierCost) || totalSupplierCost <= 0 ||
        totalSupplierCost > Number(release.amount_minor)) {
      throw fail(409, 'Total supplier costs exceed the order amount released to merchant payable. Manual financial review is required.');
    }
    if (!Number.isSafeInteger(supplierAmount) || supplierAmount <= 0) {
      throw fail(404, 'No supplier-fulfilled order items were found for this supplier.');
    }

    const payout = await SupplierPayout.create({
      payout_reference: `OBC-SP-${order.id}-${supplier.id}-${crypto.randomBytes(5).toString('hex').toUpperCase()}`,
      order_id: order.id,
      supplier_id: supplier.id,
      amount_minor: supplierAmount,
      currency_code: order.currency_code,
      status: 'PENDING_APPROVAL',
      requested_by: adminUserId
    }, { transaction });
    await enqueueFinancialAudit({ transaction, adminUserId, action: 'SUPPLIER_PAYOUT_REQUEST_CREATED', entityType: 'SUPPLIER_PAYOUT', entityId: payout.id, metadata: { status: payout.status, amount_minor: payout.amount_minor, currency_code: payout.currency_code } });

    return payout;
  });
};

const listSupplierPayouts = async ({ status, limit = 25, offset = 0 } = {}) => {
  const where = {};
  if (status) where.status = status;
  const { count, rows } = await SupplierPayout.findAndCountAll({
    where,
    include: [
      { model: Supplier, as: 'supplier', attributes: ['id', 'name', 'email', 'phone', 'status'] },
      { model: Order, as: 'order', attributes: ['id', 'order_number', 'currency_code', 'order_status', 'fulfilment_status', 'return_window_ends_at'] },
      { model: User, as: 'requestingAdmin', attributes: ['id', 'first_name', 'last_name', 'email'] },
      { model: User, as: 'approvingAdmin', attributes: ['id', 'first_name', 'last_name', 'email'] },
      { model: User, as: 'rejectingAdmin', attributes: ['id', 'first_name', 'last_name', 'email'] }
    ],
    order: [['created_at', 'DESC']],
    limit,
    offset,
    distinct: true
  });
  return { total: count, limit, offset, data: rows };
};

const approveSupplierPayout = async ({ payoutId, adminUserId, approvalNote = null }) => {
  return sequelize.transaction({
    isolationLevel: Transaction.ISOLATION_LEVELS.SERIALIZABLE
  }, async (transaction) => {
    const payoutSnapshot = await SupplierPayout.findByPk(payoutId, { transaction });
    if (!payoutSnapshot) throw fail(404, 'Supplier payout request not found.');
    // Keep the same order-first lock order used by refunds and transfer initiation.
    const order = await Order.findByPk(payoutSnapshot.order_id, { transaction, lock: transaction.LOCK.UPDATE });
    const payout = await SupplierPayout.findByPk(payoutId, {
      transaction,
      lock: transaction.LOCK.UPDATE
    });
    if (!payout) throw fail(404, 'Supplier payout request not found.');
    if (payout.status !== 'PENDING_APPROVAL') throw fail(409, 'Only pending supplier payout requests can be approved.');
    if (String(payout.requested_by) === String(adminUserId)) {
      throw fail(403, 'The administrator who requested a payout cannot approve the same payout.');
    }
    await assertOrderPayoutEligibility(order, transaction);
    const supplier = await Supplier.findByPk(payout.supplier_id, { transaction, lock: transaction.LOCK.UPDATE });
    if (!supplier || supplier.status !== 'ACTIVE') throw fail(409, 'Supplier is no longer active; payout approval is blocked.');
    const destination = await SupplierPayoutDestination.findOne({
      where: {
        supplier_id: supplier.id,
        currency_code: payout.currency_code,
        status: 'ACTIVE'
      },
      transaction,
      lock: transaction.LOCK.UPDATE
    });
    if (!destination) throw fail(409, 'Supplier must have an independently verified active bank destination in the payout currency before approval.');

    await reserveSupplierPayout({
      payoutId: String(payout.id),
      amountMinor: Number(payout.amount_minor),
      currencyCode: payout.currency_code
    }, { transaction });

    await payout.update({
      status: 'APPROVED_AWAITING_TRANSFER',
      approved_by: adminUserId,
      approval_note: approvalNote,
      approved_at: new Date()
    }, { transaction });
    await enqueueFinancialAudit({ transaction, adminUserId, action: 'SUPPLIER_PAYOUT_APPROVED', entityType: 'SUPPLIER_PAYOUT', entityId: payout.id, metadata: { status: payout.status, amount_minor: payout.amount_minor, currency_code: payout.currency_code } });
    return payout;
  });
};

const rejectSupplierPayout = async ({ payoutId, adminUserId, rejectionReason }) => {
  return sequelize.transaction(async (transaction) => {
    const payout = await SupplierPayout.findByPk(payoutId, {
      transaction,
      lock: transaction.LOCK.UPDATE
    });
    if (!payout) throw fail(404, 'Supplier payout request not found.');
    if (payout.status !== 'PENDING_APPROVAL') throw fail(409, 'Only pending supplier payout requests can be rejected.');
    if (String(payout.requested_by) === String(adminUserId)) {
      throw fail(403, 'The administrator who requested a payout cannot reject the same payout.');
    }
    await payout.update({
      status: 'REJECTED',
      rejected_by: adminUserId,
      rejection_reason: rejectionReason,
      rejected_at: new Date()
    }, { transaction });
    await enqueueFinancialAudit({ transaction, adminUserId, action: 'SUPPLIER_PAYOUT_REJECTED', entityType: 'SUPPLIER_PAYOUT', entityId: payout.id, metadata: { status: payout.status, reason_code: 'ADMIN_REJECTION' } });
    return payout;
  });
};


const cancelUnsentSupplierPayoutsForRefund = async ({ orderId }, options = {}) => {
  if (!options.transaction) throw fail(500, 'Refund payout cancellation requires the parent database transaction.');
  const payouts = await SupplierPayout.findAll({
    where: { order_id: orderId, status: { [Op.in]: ['PENDING_APPROVAL', 'APPROVED_AWAITING_TRANSFER'] } },
    transaction: options.transaction,
    lock: options.transaction.LOCK.UPDATE
  });

  for (const payout of payouts) {
    if (payout.status === 'APPROVED_AWAITING_TRANSFER') {
      await releaseSupplierPayoutReservation({
        payoutId: String(payout.id),
        amountMinor: Number(payout.amount_minor),
        currencyCode: payout.currency_code
      }, { transaction: options.transaction });
    }
    await payout.update({
      status: 'CANCELLED_REFUND',
      cancelled_at: new Date(),
      cancellation_reason: 'Cancelled because a Paystack customer refund was confirmed before supplier bank transfer.'
    }, { transaction: options.transaction });
  }
  return payouts.length;
};

module.exports = {
  createSupplierPayoutRequest,
  listSupplierPayouts,
  approveSupplierPayout,
  rejectSupplierPayout,
  cancelUnsentSupplierPayoutsForRefund
};
