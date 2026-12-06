'use strict';

const crypto = require('crypto');
const { Op } = require('sequelize');
const { sequelize } = require('../config/database');
const { WebhookEvent } = require('../models');
const paystackTransfer = require('./supplier-transfer.service');
const refundService = require('./refund.service');
const paystackService = require('./paystack.service');
const shipmentService = require('./shipment.service');

const MAX_ATTEMPTS = 12;
const LEASE_MS = 5 * 60 * 1000;

const pick = (source, keys) => {
  const output = {};
  for (const key of keys) {
    if (!source || source[key] === undefined || source[key] === null) continue;
    const value = source[key];
    if (typeof value === 'string') output[key] = value.slice(0, 1000);
    else if (typeof value === 'number' && Number.isFinite(value)) output[key] = value;
    else if (typeof value === 'boolean') output[key] = value;
  }
  return output;
};

const sanitizePaystack = (event) => {
  const data = pick(event.data || {}, [
    'id', 'reference', 'amount', 'currency', 'status', 'transfer_code',
    'domain', 'gateway_response', 'paid_at', 'channel'
  ]);
  if (event.data && event.data.recipient && typeof event.data.recipient === 'object') {
    data.recipient = pick(event.data.recipient, ['recipient_code']);
  }
  return { event: String(event.event || '').slice(0, 100), data };
};

const sanitizeAfterShip = (event) => {
  const msg = event.msg || {};
  const safeMsg = pick(msg, [
    'id', 'tracking_number', 'slug', 'tag', 'updated_at',
    'shipment_delivery_date', 'aftership_tracking_url', 'courier_tracking_link'
  ]);
  if (msg.courier_estimated_delivery_date && typeof msg.courier_estimated_delivery_date === 'object') {
    safeMsg.courier_estimated_delivery_date = pick(msg.courier_estimated_delivery_date, [
      'estimated_delivery_date', 'estimated_delivery_date_max'
    ]);
  }
  if (Array.isArray(msg.checkpoints)) {
    safeMsg.checkpoints = msg.checkpoints.slice(0, 200).map((point) => pick(point, [
      'hash', 'checkpoint_time', 'created_at', 'tag', 'message',
      'subtag_message', 'location', 'city', 'state', 'country_region'
    ]));
  }
  const timestamp = typeof event.ts === 'string' || (typeof event.ts === 'number' && Number.isFinite(event.ts)) ? event.ts : null;
  return { event: String(event.event || '').slice(0, 100), ts: timestamp, msg: safeMsg };
};

const normalizeEvent = (provider, event) => {
  if (provider === 'PAYSTACK') return sanitizePaystack(event);
  if (provider === 'AFTERSHIP') return sanitizeAfterShip(event);
  throw Object.assign(new Error('Unsupported webhook provider.'), { statusCode: 400 });
};

const enqueueWebhookEvent = async ({ provider, rawBody, event }) => {
  if (!Buffer.isBuffer(rawBody) || !rawBody.length) {
    throw Object.assign(new Error('A valid raw webhook body is required.'), { statusCode: 400 });
  }
  const normalizedProvider = String(provider || '').toUpperCase();
  const payload = normalizeEvent(normalizedProvider, event || {});
  const payloadHash = crypto.createHash('sha256').update(rawBody).digest('hex');
  const eventKey = payloadHash;
  const eventType = payload.event || 'unknown';
  const [record, created] = await WebhookEvent.findOrCreate({
    where: { provider: normalizedProvider, event_key: eventKey },
    defaults: {
      provider: normalizedProvider,
      event_type: eventType,
      event_key: eventKey,
      payload_hash: payloadHash,
      payload,
      status: 'PENDING',
      attempts: 0,
      next_attempt_at: new Date(),
      received_at: new Date()
    }
  });
  return { id: record.id, duplicate: !created, status: record.status };
};

const processEvent = async (record) => {
  if (record.provider === 'PAYSTACK') {
    const event = record.payload;
    if (event.event && event.event.startsWith('transfer.') && event.data) {
      await paystackTransfer.handleProviderTransferEvent({
        ...event.data,
        status: event.event.slice('transfer.'.length).toLowerCase()
      });
    } else if (event.event && event.event.startsWith('refund.') && event.data) {
      const status = event.event.slice('refund.'.length).replace(/-/g, '_').toLowerCase();
      await refundService.handleProviderRefundEvent({ ...event.data, status });
    } else if (event.event === 'charge.success' && event.data && event.data.reference) {
      try {
        await paystackService.verifyAndRecordPayment({ reference: event.data.reference });
      } catch (error) {
        if (error.statusCode !== 404) throw error;
      }
    }
    return;
  }
  if (record.provider === 'AFTERSHIP') {
    await shipmentService.handleTrackingWebhook(record.payload);
    return;
  }
  throw new Error('Unsupported webhook provider.');
};

const deliverWebhookEvents = async ({ limit = 50, now = new Date() } = {}) => {
  const batchLimit = Math.min(Math.max(Number.parseInt(limit, 10) || 50, 1), 100);
  const candidates = await WebhookEvent.findAll({
    where: {
      [Op.or]: [
        { status: { [Op.in]: ['PENDING', 'FAILED'] }, next_attempt_at: { [Op.lte]: now } },
        { status: 'PROCESSING', locked_until: { [Op.lte]: now } }
      ]
    },
    attributes: ['id'],
    order: [['received_at', 'ASC'], ['id', 'ASC']],
    limit: batchLimit
  });
  const results = [];
  for (const candidate of candidates) {
    let claimed;
    try {
      claimed = await sequelize.transaction(async (transaction) => {
        const event = await WebhookEvent.findByPk(candidate.id, {
          transaction, lock: transaction.LOCK.UPDATE, skipLocked: true
        });
        if (!event) return null;
        const leaseExpired = event.status === 'PROCESSING' &&
          (!event.locked_until || new Date(event.locked_until).getTime() <= now.getTime());
        const eligible = (['PENDING', 'FAILED'].includes(event.status) &&
          new Date(event.next_attempt_at).getTime() <= now.getTime()) || leaseExpired;
        if (!eligible || event.attempts >= MAX_ATTEMPTS) return null;
        await event.update({
          status: 'PROCESSING',
          attempts: event.attempts + 1,
          locked_until: new Date(Date.now() + LEASE_MS),
          lock_token: crypto.randomUUID(),
          last_error_code: null
        }, { transaction });
        return event;
      });
      if (!claimed) continue;

      await processEvent(claimed);

      await WebhookEvent.update({
        status: 'PROCESSED',
        processed_at: new Date(),
        locked_until: null,
        lock_token: null,
        last_error_code: null
      }, { where: { id: claimed.id, status: 'PROCESSING', lock_token: claimed.lock_token } });
      results.push({ id: claimed.id, processed: true });
    } catch (error) {
      if (claimed) {
        const attempts = claimed.attempts;
        const delayMs = Math.min(60 * 60 * 1000, 1000 * (2 ** Math.min(attempts, 12)));
        await WebhookEvent.update({
          status: 'FAILED',
          next_attempt_at: new Date(Date.now() + delayMs),
          locked_until: null,
          lock_token: null,
          last_error_code: String(error.name || 'WEBHOOK_PROCESSING_ERROR').slice(0, 80)
        }, { where: { id: claimed.id, status: 'PROCESSING', lock_token: claimed.lock_token } }).catch((updateError) => {
          console.error('Webhook inbox retry bookkeeping failed:', updateError.name);
        });
      }
      console.error('Webhook inbox event processing failed:', claimed ? claimed.id : candidate.id, error.name);
      results.push({ id: candidate.id, processed: false });
    }
  }
  return { examined: candidates.length, processed: results.filter((item) => item.processed).length, results };
};

const getWebhookInboxHealth = async () => {
  const grouped = await WebhookEvent.findAll({
    attributes: ['provider', 'status', [sequelize.fn('COUNT', sequelize.col('id')), 'count']],
    group: ['provider', 'status'],
    raw: true
  });
  const counts = {};
  for (const row of grouped) {
    counts[row.provider] = counts[row.provider] || { PENDING: 0, PROCESSING: 0, PROCESSED: 0, FAILED: 0 };
    counts[row.provider][row.status] = Number(row.count) || 0;
  }
  const oldestPending = await WebhookEvent.findOne({
    where: { status: { [Op.in]: ['PENDING', 'PROCESSING'] } },
    attributes: ['id', 'provider', 'event_type', 'received_at', 'attempts', 'status'],
    order: [['received_at', 'ASC']]
  });
  const recentFailed = await WebhookEvent.findAll({
    where: { status: 'FAILED' },
    attributes: ['id', 'provider', 'event_type', 'attempts', 'last_error_code', 'received_at'],
    order: [['received_at', 'DESC']],
    limit: 20
  });
  return {
    counts,
    oldest_pending: oldestPending ? {
      id: oldestPending.id,
      provider: oldestPending.provider,
      event_type: oldestPending.event_type,
      status: oldestPending.status,
      received_at: oldestPending.received_at,
      age_seconds: Math.max(0, Math.floor((Date.now() - new Date(oldestPending.received_at).getTime()) / 1000)),
      attempts: oldestPending.attempts
    } : null,
    recent_failed: recentFailed.map((event) => ({
      id: event.id,
      provider: event.provider,
      event_type: event.event_type,
      attempts: event.attempts,
      last_error_code: event.last_error_code,
      received_at: event.received_at
    }))
  };
};

module.exports = { enqueueWebhookEvent, deliverWebhookEvents, getWebhookInboxHealth, normalizeEvent };
