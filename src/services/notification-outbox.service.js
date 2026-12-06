'use strict';

const { Op } = require('sequelize');
const { sequelize } = require('../config/database');
const { NotificationOutbox, Notification } = require('../models');
const { enqueueEmailNotification } = require('./email-notification-outbox.service');

const enqueueNotification = async ({
  transaction, userId, type, title, message, data = {}, dedupeKey
}) => {
  if (!transaction || transaction.finished) {
    throw new Error('A live parent database transaction is required for notification outbox events.');
  }
  if (!userId || !type || !title || !message || !dedupeKey) {
    throw new Error('userId, type, title, message and dedupeKey are required.');
  }
  const result = await NotificationOutbox.findOrCreate({
    where: { dedupe_key: String(dedupeKey).slice(0, 180) },
    defaults: {
      user_id: userId,
      type: String(type).slice(0, 60),
      title: String(title).slice(0, 160),
      message: String(message).slice(0, 1000),
      data: data && typeof data === 'object' && !Array.isArray(data) ? data : {},
      dedupe_key: String(dedupeKey).slice(0, 180),
      status: 'PENDING',
      next_attempt_at: new Date()
    },
    transaction
  });
  await enqueueEmailNotification({ transaction, userId, type, title, message, data, dedupeKey });
  return result;
};

const deliverNotificationOutbox = async ({ limit = 50, now = new Date() } = {}) => {
  const batchLimit = Math.min(Math.max(Number.parseInt(limit, 10) || 50, 1), 100);
  const candidates = await NotificationOutbox.findAll({
    where: { status: 'PENDING', next_attempt_at: { [Op.lte]: now } },
    attributes: ['id'],
    order: [['created_at', 'ASC'], ['id', 'ASC']],
    limit: batchLimit
  });
  const results = [];
  for (const candidate of candidates) {
    try {
      const delivered = await sequelize.transaction(async (transaction) => {
        const event = await NotificationOutbox.findByPk(candidate.id, {
          transaction, lock: transaction.LOCK.UPDATE, skipLocked: true
        });
        if (!event || event.status !== 'PENDING' ||
            new Date(event.next_attempt_at).getTime() > now.getTime()) return false;

        await Notification.findOrCreate({
          where: { dedupe_key: event.dedupe_key },
          defaults: {
            user_id: event.user_id,
            type: event.type,
            title: event.title,
            message: event.message,
            data: event.data,
            dedupe_key: event.dedupe_key
          },
          transaction
        });
        await event.update({
          status: 'DELIVERED',
          attempts: event.attempts + 1,
          delivered_at: new Date(),
          last_error_code: null
        }, { transaction });
        return true;
      });
      results.push({ id: candidate.id, delivered: delivered === true });
    } catch (error) {
      try {
        await sequelize.transaction(async (transaction) => {
          const event = await NotificationOutbox.findByPk(candidate.id, {
            transaction, lock: transaction.LOCK.UPDATE
          });
          if (!event || event.status !== 'PENDING') return;
          const attempts = event.attempts + 1;
          const terminal = attempts >= 10;
          const delayMs = Math.min(60 * 60 * 1000, 1000 * (2 ** Math.min(attempts, 12)));
          await event.update({
            attempts,
            status: terminal ? 'FAILED' : 'PENDING',
            next_attempt_at: new Date(Date.now() + delayMs),
            last_error_code: String(error.name || 'NOTIFICATION_DELIVERY_ERROR').slice(0, 80)
          }, { transaction });
        });
      } catch (retryError) {
        console.error('Notification outbox retry bookkeeping failed:', retryError.name || 'RetryBookkeepingError');
      }
      console.error('Notification outbox delivery failed:', candidate.id, error.name || 'NotificationDeliveryError');
      results.push({ id: candidate.id, delivered: false });
    }
  }
  return {
    examined: candidates.length,
    delivered: results.filter((item) => item.delivered).length,
    results
  };
};

const getNotificationOutboxHealth = async () => {
  const grouped = await NotificationOutbox.findAll({
    attributes: ['status', [sequelize.fn('COUNT', sequelize.col('id')), 'count']],
    group: ['status'],
    raw: true
  });
  const counts = { PENDING: 0, DELIVERED: 0, FAILED: 0 };
  for (const row of grouped) {
    if (Object.prototype.hasOwnProperty.call(counts, row.status)) counts[row.status] = Number(row.count) || 0;
  }
  const oldestPending = await NotificationOutbox.findOne({
    where: { status: 'PENDING' },
    attributes: ['id', 'created_at'],
    order: [['created_at', 'ASC']]
  });
  const recentFailed = await NotificationOutbox.findAll({
    where: { status: 'FAILED' },
    attributes: ['id', 'type', 'attempts', 'last_error_code', 'created_at'],
    order: [['created_at', 'DESC']],
    limit: 20
  });
  return {
    counts,
    oldest_pending_at: oldestPending ? oldestPending.created_at : null,
    oldest_pending_age_seconds: oldestPending
      ? Math.max(0, Math.floor((Date.now() - new Date(oldestPending.created_at).getTime()) / 1000))
      : null,
    recent_failed: recentFailed.map((row) => ({
      id: row.id, type: row.type, attempts: row.attempts,
      last_error_code: row.last_error_code, created_at: row.created_at
    }))
  };
};

module.exports = { enqueueNotification, deliverNotificationOutbox, getNotificationOutboxHealth };