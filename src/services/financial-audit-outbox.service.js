'use strict';

const { Op, Transaction } = require('sequelize');
const { sequelize } = require('../config/database');
const { FinancialAuditOutbox, FinancialAuditLog } = require('../models');
const { safeMetadata } = require('./financial-audit.service');

const enqueueFinancialAudit = async ({
  transaction,
  adminUserId,
  action,
  entityType,
  entityId,
  outcome = 'SUCCESS',
  metadata = {},
  ipAddress = null,
  userAgent = null
}) => {
  if (!transaction || transaction.finished) {
    throw new Error('A live parent database transaction is required for financial audit outbox events.');
  }
  if (!adminUserId || !action || !entityType || entityId === undefined || entityId === null) {
    throw new Error('adminUserId, action, entityType and entityId are required for financial audit events.');
  }
  return FinancialAuditOutbox.create({
    admin_user_id: adminUserId,
    action: String(action).slice(0, 80),
    entity_type: String(entityType).slice(0, 40),
    entity_id: String(entityId).slice(0, 100),
    outcome,
    metadata: safeMetadata(metadata),
    ip_address: String(ipAddress || '').slice(0, 64) || null,
    user_agent: String(userAgent || '').slice(0, 500) || null,
    status: 'PENDING',
    next_attempt_at: new Date()
  }, { transaction });
};

const deliverFinancialAuditOutbox = async ({ limit = 50, now = new Date() } = {}) => {
  const batchLimit = Math.min(Math.max(Number.parseInt(limit, 10) || 50, 1), 100);
  const candidates = await FinancialAuditOutbox.findAll({
    where: { status: 'PENDING', next_attempt_at: { [Op.lte]: now } },
    attributes: ['id'],
    order: [['created_at', 'ASC'], ['id', 'ASC']],
    limit: batchLimit
  });

  const results = [];
  for (const candidate of candidates) {
    try {
      const delivered = await sequelize.transaction(async (transaction) => {
        const event = await FinancialAuditOutbox.findByPk(candidate.id, {
          transaction,
          lock: transaction.LOCK.UPDATE,
          skipLocked: true
        });
        if (!event || event.status !== 'PENDING' || new Date(event.next_attempt_at).getTime() > now.getTime()) {
          return false;
        }

        await FinancialAuditLog.create({
          outbox_event_id: event.id,
          admin_user_id: event.admin_user_id,
          action: event.action,
          entity_type: event.entity_type,
          entity_id: event.entity_id,
          outcome: event.outcome,
          metadata: event.metadata,
          ip_address: event.ip_address,
          user_agent: event.user_agent
        }, { transaction });

        await event.update({
          status: 'DELIVERED',
          attempts: event.attempts + 1,
          delivered_at: new Date(),
          last_error_code: null
        }, { transaction });
        return true;
      });
      results.push({ id: candidate.id, delivered: delivered === true, skipped: delivered !== true });
    } catch (error) {
      try {
        await sequelize.transaction(async (transaction) => {
          const event = await FinancialAuditOutbox.findByPk(candidate.id, {
            transaction,
            lock: transaction.LOCK.UPDATE
          });
          if (!event || event.status !== 'PENDING') return;
          const attempts = event.attempts + 1;
          const terminal = attempts >= 10;
          const delayMs = Math.min(60 * 60 * 1000, 1000 * (2 ** Math.min(attempts, 12)));
          await event.update({
            attempts,
            status: terminal ? 'FAILED' : 'PENDING',
            next_attempt_at: new Date(Date.now() + delayMs),
            last_error_code: String(error.name || 'AUDIT_DELIVERY_ERROR').slice(0, 80)
          }, { transaction });
        });
      } catch (retryError) {
        console.error('Financial audit outbox retry bookkeeping failed:', retryError.name || 'RetryBookkeepingError');
      }
      console.error('Financial audit outbox delivery failed:', candidate.id, error.name || 'AuditDeliveryError');
      results.push({ id: candidate.id, delivered: false });
    }
  }
  return { examined: candidates.length, delivered: results.filter((item) => item.delivered).length, results };
};

const getFinancialAuditOutboxHealth = async ({ failedLimit = 20 } = {}) => {
  const [grouped, oldestPending, recentFailed] = await Promise.all([
    FinancialAuditOutbox.findAll({
      attributes: ['status', [sequelize.fn('COUNT', sequelize.col('id')), 'count']],
      group: ['status'],
      raw: true
    }),
    FinancialAuditOutbox.findOne({
      where: { status: 'PENDING' },
      attributes: ['id', 'created_at'],
      order: [['created_at', 'ASC']]
    }),
    FinancialAuditOutbox.findAll({
      where: { status: 'FAILED' },
      attributes: ['id', 'action', 'entity_type', 'entity_id', 'attempts', 'last_error_code', 'created_at'],
      order: [['created_at', 'DESC']],
      limit: Math.min(Math.max(Number.parseInt(failedLimit, 10) || 20, 1), 50)
    })
  ]);
  const counts = { PENDING: 0, DELIVERED: 0, FAILED: 0 };
  for (const row of grouped) {
    if (Object.prototype.hasOwnProperty.call(counts, row.status)) counts[row.status] = Number(row.count) || 0;
  }
  return {
    counts,
    oldest_pending_at: oldestPending ? oldestPending.created_at : null,
    oldest_pending_age_seconds: oldestPending
      ? Math.max(0, Math.floor((Date.now() - new Date(oldestPending.created_at).getTime()) / 1000))
      : null,
    recent_failed: recentFailed.map((row) => ({
      id: row.id, action: row.action, entity_type: row.entity_type,
      entity_id: row.entity_id, attempts: row.attempts,
      last_error_code: row.last_error_code, created_at: row.created_at
    }))
  };
};

module.exports = { enqueueFinancialAudit, deliverFinancialAuditOutbox, getFinancialAuditOutboxHealth };