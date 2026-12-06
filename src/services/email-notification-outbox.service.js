'use strict';

const { Op } = require('sequelize');
const { sequelize } = require('../config/database');
const { EmailNotificationOutbox, User, NotificationPreference } = require('../models');
const { sendTransactionalEmail, escapeHtml } = require('../config/email');

const EMAIL_EVENT_TYPES = new Set([
  'ORDER_PLACED', 'ORDER_EXPIRED', 'PAYMENT_SUCCESS', 'ORDER_PROCESSING', 'REFUND_REQUESTED',
  'REFUND_PROCESSED', 'REFUND_FAILED', 'ORDER_SHIPPED', 'SHIPMENT_IN_TRANSIT',
  'SHIPMENT_OUT_FOR_DELIVERY', 'SHIPMENT_EXCEPTION', 'ORDER_DELIVERED'
]);
const PROCESSING_LEASE_MS = 2 * 60 * 1000;
const OPTIONAL_SHIPPING_EMAIL_TYPES = new Set([
  'ORDER_SHIPPED', 'SHIPMENT_IN_TRANSIT', 'SHIPMENT_OUT_FOR_DELIVERY',
  'SHIPMENT_EXCEPTION', 'ORDER_DELIVERED'
]);

const enqueueEmailNotification = async ({ transaction, userId, type, title, message, data = {}, dedupeKey }) => {
  if (!EMAIL_EVENT_TYPES.has(type)) return null;
  if (!transaction || transaction.finished) {
    throw new Error('A live parent database transaction is required for email outbox events.');
  }
  return EmailNotificationOutbox.findOrCreate({
    where: { dedupe_key: String(dedupeKey).slice(0, 180) },
    defaults: {
      user_id: userId, type, title: String(title).slice(0, 160),
      message: String(message).slice(0, 1000),
      data: data && typeof data === 'object' && !Array.isArray(data) ? data : {},
      dedupe_key: String(dedupeKey).slice(0, 180), status: 'PENDING',
      next_attempt_at: new Date()
    },
    transaction
  });
};

const deliverEmailNotificationOutbox = async ({ limit = 25, now = new Date() } = {}) => {
  const batchLimit = Math.min(Math.max(Number.parseInt(limit, 10) || 25, 1), 50);
  const candidates = await EmailNotificationOutbox.findAll({
    where: { [Op.or]: [
      { status: 'PENDING', next_attempt_at: { [Op.lte]: now } },
      { status: 'PROCESSING', next_attempt_at: { [Op.lte]: now } }
    ] },
    attributes: ['id'], order: [['created_at', 'ASC'], ['id', 'ASC']], limit: batchLimit
  });
  const results = [];
  for (const candidate of candidates) {
    let claimed;
    try {
      claimed = await sequelize.transaction(async (transaction) => {
        const row = await EmailNotificationOutbox.findByPk(candidate.id, {
          transaction, lock: transaction.LOCK.UPDATE, skipLocked: true
        });
        if (!row || !['PENDING', 'PROCESSING'].includes(row.status) ||
            new Date(row.next_attempt_at).getTime() > now.getTime()) return null;
        const user = await User.findByPk(row.user_id, { transaction });
        if (!user || !user.email || !user.email_verified_at) {
          await row.update({ status: 'SKIPPED', attempts: row.attempts + 1 }, { transaction });
          return { skipped: true };
        }
        if (OPTIONAL_SHIPPING_EMAIL_TYPES.has(row.type)) {
          const preferences = await NotificationPreference.findOne({
            where: { user_id: user.id }, transaction
          });
          if (preferences && preferences.email_shipping_updates === false) {
            await row.update({ status: 'SKIPPED', attempts: row.attempts + 1 }, { transaction });
            return { skipped: true, preference: 'email_shipping_updates' };
          }
        }
        await row.update({
          status: 'PROCESSING',
          next_attempt_at: new Date(Date.now() + PROCESSING_LEASE_MS)
        }, { transaction });
        return {
          id: row.id, email: user.email,
          name: [user.first_name, user.last_name].filter(Boolean).join(' '),
          type: row.type, title: row.title, message: row.message,
          data: row.data || {}, attempts: row.attempts
        };
      });
      if (!claimed || claimed.skipped) {
        results.push({ id: candidate.id, delivered: false, skipped: true });
        continue;
      }

      const orderId = claimed.data.order_id ? escapeHtml(String(claimed.data.order_id)) : null;
      const htmlContent = `<!doctype html><html><body style="font-family:Arial,sans-serif;color:#101F3D"><div style="max-width:600px;margin:auto;padding:24px"><h2>OfficialBamClothings</h2><h3>${escapeHtml(claimed.title)}</h3><p>Hello ${escapeHtml(claimed.name)},</p><p>${escapeHtml(claimed.message)}</p>${orderId ? `<p>Order reference: ${orderId}</p>` : ''}<p>Sign in to your account for more details.</p></div></body></html>`;
      let attachment = [];
      if (claimed.type === 'PAYMENT_SUCCESS' && claimed.data.order_id) {
        const { createReceiptPdf } = require('./receipt.service');
        const receipt = await createReceiptPdf({ orderId: claimed.data.order_id, userId: claimed.data.user_id || null });
        attachment = [{ name: receipt.filename, content: receipt.buffer.toString('base64') }];
      }
      await sendTransactionalEmail({
        to: claimed.email, toName: claimed.name, subject: claimed.title, htmlContent, attachment,
        textContent: `OfficialBamClothings — ${claimed.title}. ${claimed.message}${orderId ? ` Order reference: ${orderId}.` : ''}`,
        tags: ['customer-notification', claimed.type.toLowerCase().replace(/_/g, '-')]
      });
      await EmailNotificationOutbox.update({
        status: 'DELIVERED', attempts: claimed.attempts + 1,
        delivered_at: new Date(), last_error_code: null
      }, { where: { id: claimed.id, status: 'PROCESSING' } });
      results.push({ id: candidate.id, delivered: true });
    } catch (error) {
      try {
        await sequelize.transaction(async (transaction) => {
          const row = await EmailNotificationOutbox.findByPk(candidate.id, {
            transaction, lock: transaction.LOCK.UPDATE
          });
          if (!row || row.status !== 'PROCESSING') return;
          const attempts = row.attempts + 1;
          const terminal = attempts >= 10;
          const delayMs = Math.min(60 * 60 * 1000, 1000 * (2 ** Math.min(attempts, 12)));
          await row.update({
            attempts, status: terminal ? 'FAILED' : 'PENDING',
            next_attempt_at: new Date(Date.now() + delayMs),
            last_error_code: String(error.name || 'EMAIL_DELIVERY_ERROR').slice(0, 80)
          }, { transaction });
        });
      } catch (retryError) {
        console.error('Email outbox retry bookkeeping failed:', retryError.name || 'Error');
      }
      console.error('Email notification delivery failed:', candidate.id, error.name || 'Error');
      results.push({ id: candidate.id, delivered: false });
    }
  }
  return { examined: candidates.length, delivered: results.filter((item) => item.delivered).length, results };
};

const getEmailNotificationOutboxHealth = async () => {
  const grouped = await EmailNotificationOutbox.findAll({
    attributes: ['status', [sequelize.fn('COUNT', sequelize.col('id')), 'count']],
    group: ['status'], raw: true
  });
  const counts = { PENDING: 0, PROCESSING: 0, DELIVERED: 0, FAILED: 0, SKIPPED: 0 };
  for (const row of grouped) if (Object.prototype.hasOwnProperty.call(counts, row.status)) counts[row.status] = Number(row.count) || 0;
  const oldestPending = await EmailNotificationOutbox.findOne({
    where: { status: 'PENDING' }, attributes: ['id', 'created_at'], order: [['created_at', 'ASC']]
  });
  const staleProcessingWhere = { status: 'PROCESSING', next_attempt_at: { [Op.lte]: new Date() } };
  const [staleProcessingCount, oldestStaleProcessing] = await Promise.all([
    EmailNotificationOutbox.count({ where: staleProcessingWhere }),
    EmailNotificationOutbox.findOne({ where: staleProcessingWhere, attributes: ['id', 'created_at'], order: [['created_at', 'ASC']] })
  ]);
  const recentFailed = await EmailNotificationOutbox.findAll({
    where: { status: 'FAILED' }, attributes: ['id', 'type', 'attempts', 'last_error_code', 'created_at'],
    order: [['created_at', 'DESC']], limit: 20
  });
  return {
    counts,
    oldest_pending_at: oldestPending ? oldestPending.created_at : null,
    oldest_pending_age_seconds: oldestPending ? Math.max(0, Math.floor((Date.now() - new Date(oldestPending.created_at).getTime()) / 1000)) : null,
    stale_processing_count: staleProcessingCount,
    oldest_stale_processing_age_seconds: oldestStaleProcessing ? Math.max(0, Math.floor((Date.now() - new Date(oldestStaleProcessing.created_at).getTime()) / 1000)) : null,
    recent_failed: recentFailed.map((row) => ({ id: row.id, type: row.type, attempts: row.attempts, last_error_code: row.last_error_code, created_at: row.created_at }))
  };
};

module.exports = { enqueueEmailNotification, deliverEmailNotificationOutbox, getEmailNotificationOutboxHealth };
