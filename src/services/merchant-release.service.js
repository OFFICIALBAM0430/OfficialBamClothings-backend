'use strict';

const crypto = require('crypto');
const { Op, Transaction } = require('sequelize');
const { sequelize } = require('../config/database');
const { Order, Payment, Refund, MerchantRelease } = require('../models');
const { releaseEscrowToMerchant } = require('./escrow-ledger.service');
const { enqueueFinancialAudit } = require('./financial-audit-outbox.service');

const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const ACTIVE_REFUND_STATUSES = ['INITIATING', 'INITIATION_UNKNOWN', 'PENDING', 'PROCESSING', 'NEEDS_ATTENTION'];
const RETURN_WINDOW_DAYS = 2;

const markOrderDelivered = async ({ orderId, adminUserId }) => {
  return sequelize.transaction(async (transaction) => {
    const order = await Order.findByPk(orderId, { transaction, lock: transaction.LOCK.UPDATE });
    if (!order) throw fail(404, 'Order not found.');
    if (order.delivered_at) return order;
    if (!['PAID', 'PARTIALLY_REFUNDED'].includes(order.payment_status) ||
        ['CANCELLED', 'REFUNDED', 'PENDING_PAYMENT'].includes(order.order_status)) {
      throw fail(409, 'Only a paid, non-cancelled order can be marked as delivered.');
    }
    const deliveredAt = new Date();
    const returnWindowEndsAt = new Date(deliveredAt.getTime() + RETURN_WINDOW_DAYS * 24 * 60 * 60 * 1000);
    await order.update({
      delivered_at: deliveredAt,
      return_window_ends_at: returnWindowEndsAt,
      delivered_by: adminUserId,
      fulfilment_status: 'DELIVERED',
      order_status: 'DELIVERED'
    }, { transaction });
    await enqueueFinancialAudit({ transaction, adminUserId, action: 'ORDER_MARKED_DELIVERED', entityType: 'ORDER', entityId: order.id, metadata: { status: order.fulfilment_status } });
    return order;
  });
};

const releaseOneEligibleOrder = async (orderId, now = new Date()) => {
  return sequelize.transaction({
    isolationLevel: Transaction.ISOLATION_LEVELS.SERIALIZABLE
  }, async (transaction) => {
    const order = await Order.findByPk(orderId, { transaction, lock: transaction.LOCK.UPDATE });
    if (!order || order.fulfilment_status !== 'DELIVERED' || !order.return_window_ends_at ||
        new Date(order.return_window_ends_at).getTime() > now.getTime()) return { released: false, reason: 'RETURN_WINDOW_ACTIVE' };
    // A stale/missing refund row must not make a REFUND_PENDING or fully
    // REFUNDED order releasable. Only paid or partially-refunded orders can
    // move their remaining escrow to merchant payable.
    if (!['PAID', 'PARTIALLY_REFUNDED'].includes(order.payment_status)) {
      return { released: false, reason: 'PAYMENT_NOT_RELEASABLE' };
    }

    const existing = await MerchantRelease.findOne({ where: { order_id: order.id }, transaction, lock: transaction.LOCK.UPDATE });
    if (existing) return { released: false, reason: 'ALREADY_RELEASED', release: existing };

    const blockedRefund = await Refund.findOne({
      where: { order_id: order.id, status: { [Op.in]: ACTIVE_REFUND_STATUSES } },
      transaction,
      lock: transaction.LOCK.UPDATE
    });
    if (blockedRefund) return { released: false, reason: 'REFUND_PENDING' };

    const payments = await Payment.findAll({
      where: { order_id: order.id, provider: 'PAYSTACK', status: 'SUCCESS' },
      transaction,
      lock: transaction.LOCK.UPDATE
    });
    if (!payments.length) return { released: false, reason: 'NO_SUCCESSFUL_PAYMENT' };
    const paidAmount = payments.reduce((sum, payment) => sum + Number(payment.amount_minor), 0);
    if (!Number.isSafeInteger(paidAmount) || paidAmount !== Number(order.total_minor)) {
      throw fail(409, 'Captured payment total does not match the order total. Manual payment review is required before release.');
    }
    const processedRefunds = await Refund.findAll({
      where: { order_id: order.id, status: 'PROCESSED' },
      transaction,
      lock: transaction.LOCK.UPDATE
    });
    const refundedAmount = processedRefunds.reduce((sum, refund) => sum + Number(refund.amount_minor), 0);
    const releaseAmount = paidAmount - refundedAmount;
    if (!Number.isSafeInteger(releaseAmount) || releaseAmount <= 0) {
      return { released: false, reason: 'NO_RELEASABLE_BALANCE' };
    }
    if (payments.some((payment) => payment.currency_code !== order.currency_code)) {
      throw fail(409, 'Payment currency does not match the order currency.');
    }

    const releaseId = crypto.randomUUID();
    const ledgerReference = `ORDER-${order.id}-${releaseId}`;
    await releaseEscrowToMerchant({
      releaseId: ledgerReference,
      amountMinor: releaseAmount,
      currencyCode: order.currency_code
    }, { transaction });

    const release = await MerchantRelease.create({
      order_id: order.id,
      amount_minor: releaseAmount,
      currency_code: order.currency_code,
      status: 'RELEASED_TO_PAYABLE',
      ledger_reference: ledgerReference,
      released_at: now
    }, { transaction });

    return { released: true, release };
  });
};

const releaseEligibleEscrows = async () => {
  const dueOrders = await Order.findAll({
    where: {
      fulfilment_status: 'DELIVERED',
      return_window_ends_at: { [Op.lte]: new Date() }
    },
    attributes: ['id'],
    order: [['return_window_ends_at', 'ASC']],
    limit: 100
  });
  const results = [];
  for (const order of dueOrders) {
    try {
      results.push({ orderId: order.id, ...(await releaseOneEligibleOrder(order.id)) });
    } catch (error) {
      // A single order must not stop the release worker from processing others.
      console.error('Escrow release failed for order:', order.id, error.message);
      results.push({ orderId: order.id, released: false, reason: 'PROCESSING_ERROR' });
    }
  }
  return results;
};

module.exports = { markOrderDelivered, releaseOneEligibleOrder, releaseEligibleEscrows };
