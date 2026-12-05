'use strict';

const crypto = require('crypto');
const { Transaction } = require('sequelize');
const { sequelize } = require('../config/database');
const { User, Order, Payment } = require('../models');
const { postPaymentToEscrow } = require('./escrow-ledger.service');
const { enqueueNotification } = require('./notification-outbox.service');

const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const apiRequest = async (path, options = {}) => {
  const secret = process.env.PAYSTACK_SECRET_KEY;
  if (!secret) throw fail(503, 'Paystack is not configured on the server.');
  const response = await fetch(`https://api.paystack.co${path}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${secret}`,
      'Content-Type': 'application/json',
      ...(options.headers || {})
    },
    signal: AbortSignal.timeout(20000)
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || payload.status !== true) {
    const error = fail(502, 'The payment provider could not complete the request. Please try again.');
    error.providerStatus = response.status;
    throw error;
  }
  return payload.data;
};

const supportedCurrencies = () => (process.env.PAYSTACK_SUPPORTED_CURRENCIES || 'NGN')
  .split(',').map((currency) => currency.trim().toUpperCase()).filter(Boolean);

const initializePayment = async ({ userId, orderId }) => {
  const setup = await sequelize.transaction(async (transaction) => {
    const order = await Order.findOne({
      where: { id: orderId, user_id: userId },
      transaction,
      lock: transaction.LOCK.UPDATE
    });
    if (!order) throw fail(404, 'Order not found.');
    if (order.payment_status === 'PAID') throw fail(409, 'This order has already been paid.');
    if (order.order_status !== 'PENDING_PAYMENT') throw fail(409, 'This order is not awaiting payment.');
    if (new Date(order.reservation_expires_at).getTime() <= Date.now()) {
      throw fail(409, 'The stock reservation has expired. Create a new order before paying.');
    }
    if (!supportedCurrencies().includes(order.currency_code)) {
      throw fail(422, `Paystack is not enabled for ${order.currency_code} in this environment. Configure only currencies enabled on your Paystack account.`);
    }
    const existing = await Payment.findOne({
      where: {
        order_id: order.id,
        provider: 'PAYSTACK',
        status: ['INITIATING', 'INITIATION_UNKNOWN', 'PENDING']
      },
      order: [['created_at', 'DESC']],
      transaction,
      lock: transaction.LOCK.UPDATE
    });
    if (existing) {
      if (existing.status === 'PENDING' && existing.raw_response && existing.raw_response.authorization_url) {
        return { order, payment: existing, reuse: true };
      }
      // Never create a second provider reference while an earlier initialization
      // is still running or its outcome is uncertain. Paystack may have accepted
      // the first request even if this server did not receive its response.
      throw fail(409, existing.status === 'INITIATING'
        ? 'Payment initialization is already in progress. Wait briefly and retry.'
        : existing.status === 'INITIATION_UNKNOWN'
          ? 'The previous payment initialization has an uncertain provider outcome. Contact support before retrying to avoid a duplicate charge.'
          : 'The existing payment initialization is incomplete. Contact support before retrying.');
    }
    const payment = await Payment.create({
      order_id: order.id,
      provider: 'PAYSTACK',
      provider_reference: `OBC-${order.id}-${crypto.randomBytes(12).toString('hex')}`,
      amount_minor: Number(order.total_minor),
      currency_code: order.currency_code,
      status: 'INITIATING',
      raw_response: null
    }, { transaction });
    return { order, payment, reuse: false };
  });

  if (setup.reuse) {
    return {
      payment_id: setup.payment.id,
      reference: setup.payment.provider_reference,
      authorization_url: setup.payment.raw_response.authorization_url,
      access_code: setup.payment.raw_response.access_code,
      amount_minor: Number(setup.payment.amount_minor),
      currency_code: setup.payment.currency_code
    };
  }

  const user = await User.findByPk(userId, { attributes: ['id', 'email', 'first_name', 'last_name'] });
  if (!user) throw fail(404, 'Customer account not found.');

  try {
    const data = await apiRequest('/transaction/initialize', {
      method: 'POST',
      body: JSON.stringify({
        email: user.email,
        amount: Number(setup.payment.amount_minor),
        currency: setup.payment.currency_code,
        reference: setup.payment.provider_reference,
        ...(process.env.PAYSTACK_CALLBACK_URL ? { callback_url: process.env.PAYSTACK_CALLBACK_URL } : {}),
        metadata: {
          order_id: String(setup.order.id),
          order_number: setup.order.order_number,
          payment_id: String(setup.payment.id)
        }
      })
    });
    const orderStillPayable = await sequelize.transaction(async (transaction) => {
      const currentOrder = await Order.findByPk(setup.order.id, {
        transaction,
        lock: transaction.LOCK.UPDATE
      });
      return Boolean(currentOrder &&
        currentOrder.order_status === 'PENDING_PAYMENT' &&
        currentOrder.payment_status === 'UNPAID' &&
        new Date(currentOrder.reservation_expires_at).getTime() > Date.now());
    });
    if (!orderStillPayable) {
      await setup.payment.update({ status: 'EXPIRED', raw_response: { error: 'ORDER_RESERVATION_EXPIRED_DURING_INITIALIZATION' } });
      throw fail(409, 'The order reservation expired while payment was being initialized. Please create a new order.');
    }
    if (!data.authorization_url || !data.access_code || data.reference !== setup.payment.provider_reference) {
      await setup.payment.update({ status: 'INITIATION_UNKNOWN', raw_response: { error: 'INVALID_PROVIDER_INITIALIZATION_RESPONSE' } });
      throw fail(502, 'The payment provider returned an incomplete initialization response. Its outcome must be reconciled before another payment attempt.');
    }
    await setup.payment.update({
      status: 'PENDING',
      raw_response: {
        authorization_url: data.authorization_url,
        access_code: data.access_code
      }
    });
    return {
      payment_id: setup.payment.id,
      reference: data.reference,
      authorization_url: data.authorization_url,
      access_code: data.access_code,
      amount_minor: Number(setup.payment.amount_minor),
      currency_code: setup.payment.currency_code
    };
  } catch (error) {
    if (setup.payment.status === 'INITIATING') {
      const ambiguous = !Number.isInteger(error.providerStatus) ||
        error.providerStatus === 408 ||
        error.providerStatus === 409 ||
        error.providerStatus >= 500;
      await setup.payment.update({
        status: ambiguous ? 'INITIATION_UNKNOWN' : 'INITIATION_FAILED',
        raw_response: {
          error: ambiguous ? 'PROVIDER_INITIALIZATION_OUTCOME_UNKNOWN' : 'PROVIDER_REJECTED_INITIALIZATION',
          provider_status: Number.isInteger(error.providerStatus) ? error.providerStatus : null
        }
      });
    }
    throw error;
  }
};

const verifyAndRecordPayment = async ({ reference, userId = null }) => {
  if (typeof reference !== 'string' || !/^[A-Za-z0-9.=_-]{1,120}$/.test(reference)) throw fail(400, 'Invalid payment reference.');
  const payment = await Payment.findOne({
    where: { provider: 'PAYSTACK', provider_reference: reference },
    include: [{ model: Order, as: 'order' }]
  });
  if (!payment || (userId && String(payment.order.user_id) !== String(userId))) throw fail(404, 'Payment not found.');
  const data = await apiRequest(`/transaction/verify/${encodeURIComponent(reference)}`, { method: 'GET' });

  const amountMatches = Number(data.amount) === Number(payment.amount_minor);
  const currencyMatches = String(data.currency || '').toUpperCase() === payment.currency_code;
  const referenceMatches = data.reference === reference;
  const providerStatus = String(data.status || '').toLowerCase();

  if (!referenceMatches || !amountMatches || !currencyMatches) {
    await sequelize.transaction(async (transaction) => {
      const lockedPayment = await Payment.findByPk(payment.id, { transaction, lock: transaction.LOCK.UPDATE });
      const lockedOrder = await Order.findByPk(payment.order_id, { transaction, lock: transaction.LOCK.UPDATE });
      await lockedPayment.update({
        status: 'AMOUNT_MISMATCH',
        raw_response: {
          provider_status: providerStatus,
          received_amount_minor: Number(data.amount),
          received_currency_code: data.currency,
          reference_matches: referenceMatches
        }
      }, { transaction });
      await lockedOrder.update({ order_status: 'PAYMENT_REVIEW', payment_status: 'REVIEW_REQUIRED' }, { transaction });
    });
    throw fail(409, 'Payment details did not match the order. The order has been placed on payment review; contact support.');
  }

  if (providerStatus !== 'success') {
    const mapped = ['failed', 'abandoned', 'reversed'].includes(providerStatus) ? providerStatus.toUpperCase() : 'PENDING';
    const outcome = await sequelize.transaction(async (transaction) => {
      const lockedPayment = await Payment.findByPk(payment.id, {
        transaction,
        lock: transaction.LOCK.UPDATE
      });
      const lockedOrder = await Order.findByPk(payment.order_id, {
        transaction,
        lock: transaction.LOCK.UPDATE
      });
      if (!lockedPayment || !lockedOrder) throw fail(404, 'Payment record not found.');
      // Provider verification requests can complete out of order. A stale
      // pending/failed response must never downgrade a payment already
      // committed as successful by another verification or webhook.
      if (lockedPayment.status === 'SUCCESS') {
        return {
          paid: true,
          status: 'SUCCESS',
          reference,
          order_number: lockedOrder.order_number,
          order_status: lockedOrder.order_status,
          payment_status: lockedOrder.payment_status
        };
      }
      if (lockedPayment.status === 'AMOUNT_MISMATCH') {
        return { paid: false, status: 'AMOUNT_MISMATCH', reference, manual_review_required: true };
      }
      await lockedPayment.update({
        status: mapped,
        raw_response: { provider_status: providerStatus, gateway_response: data.gateway_response || null }
      }, { transaction });
      return { paid: false, status: mapped, reference };
    });
    return outcome;
  }

  // Post the verified capture first. The journal reference is unique, so if
  // the following database update fails, a retry will safely reuse this entry.
  await postPaymentToEscrow({
    paymentId: payment.id,
    amountMinor: Number(payment.amount_minor),
    currencyCode: payment.currency_code
  });

  const committed = await sequelize.transaction({
    isolationLevel: Transaction.ISOLATION_LEVELS.SERIALIZABLE
  }, async (transaction) => {
    const lockedPayment = await Payment.findByPk(payment.id, { transaction, lock: transaction.LOCK.UPDATE });
    const lockedOrder = await Order.findByPk(payment.order_id, { transaction, lock: transaction.LOCK.UPDATE });
    const expired = new Date(lockedOrder.reservation_expires_at).getTime() <= Date.now();
    await lockedPayment.update({
      status: 'SUCCESS',
      verified_at: lockedPayment.verified_at || new Date(),
      raw_response: {
        provider_status: 'success',
        paid_at: data.paid_at || null,
        channel: data.channel || null,
        gateway_response: data.gateway_response || null,
        provider_transaction_id: data.id || null
      }
    }, { transaction });
    const refundLifecycleActive = ['REFUND_PENDING', 'PARTIALLY_REFUNDED', 'REFUNDED'].includes(lockedOrder.payment_status);
    await lockedOrder.update({
      payment_status: refundLifecycleActive ? lockedOrder.payment_status : 'PAID',
      order_status: refundLifecycleActive
        ? lockedOrder.order_status
        : expired ? 'PAYMENT_REVIEW' : 'CONFIRMED'
    }, { transaction });
    await enqueueNotification({
      transaction,
      userId: lockedOrder.user_id,
      type: 'PAYMENT_SUCCESS',
      title: 'Payment confirmed',
      message: `Payment for order ${lockedOrder.order_number} was successful.`,
      data: { order_id: String(lockedOrder.id), order_number: lockedOrder.order_number },
      dedupeKey: `payment-success:${lockedPayment.id}`
    });
    return { payment: lockedPayment, order: lockedOrder, expired };
  });

  return {
    paid: true,
    status: 'SUCCESS',
    reference,
    order_number: committed.order.order_number,
    order_status: committed.order.order_status,
    payment_status: committed.order.payment_status,
    manual_review_required: committed.expired
  };
};

const verifyWebhookSignature = (signatureHeader, rawBody) => {
  if (!Buffer.isBuffer(rawBody) || !signatureHeader) return false;
  const signingSecret = process.env.PAYSTACK_WEBHOOK_SECRET;
  if (signingSecret && signatureHeader.startsWith('t=')) {
    const parts = signatureHeader.split(',');
    const timestampPart = parts.find((part) => part.startsWith('t='));
    const timestamp = timestampPart ? Number(timestampPart.slice(2)) : NaN;
    if (!Number.isInteger(timestamp) || Math.abs(Date.now() / 1000 - timestamp) > 300) return false;
    const expected = crypto.createHmac('sha512', signingSecret)
      .update(String(timestamp)).update('.').update(rawBody).digest('hex');
    const candidates = parts.filter((part) => part.startsWith('v1=')).map((part) => part.slice(3).split(':').pop());
    return candidates.some((candidate) => {
      if (!/^[a-f0-9]{128}$/i.test(candidate)) return false;
      const left = Buffer.from(expected, 'hex');
      const right = Buffer.from(candidate, 'hex');
      return left.length === right.length && crypto.timingSafeEqual(left, right);
    });
  }

  const legacySecret = process.env.PAYSTACK_SECRET_KEY;
  if (!legacySecret) return false;
  const expected = crypto.createHmac('sha512', legacySecret).update(rawBody).digest('hex');
  if (!/^[a-f0-9]{128}$/i.test(signatureHeader)) return false;
  const left = Buffer.from(expected, 'hex');
  const right = Buffer.from(signatureHeader, 'hex');
  return left.length === right.length && crypto.timingSafeEqual(left, right);
};

module.exports = { initializePayment, verifyAndRecordPayment, verifyWebhookSignature };