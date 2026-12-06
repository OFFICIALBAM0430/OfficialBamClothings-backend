'use strict';

const { Op } = require('sequelize');
const { FinancialAuditLog } = require('../models');

const ALLOWED_METADATA = new Set([
  'status', 'previous_status', 'amount_minor', 'currency_code',
  'reason_code', 'transfer_reference', 'payout_reference', 'provider_status'
]);

const safeMetadata = (input = {}) => {
  const output = {};
  for (const [key, value] of Object.entries(input || {})) {
    if (!ALLOWED_METADATA.has(key) || value === undefined || value === null) continue;
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
      output[key] = String(value).slice(0, 120);
    }
  }
  return output;
};

const recordFinancialAudit = async ({ req, action, entityType, entityId, outcome = 'SUCCESS', metadata = {} }) => {
  try {
    if (!req || !req.user || !req.user.id) return;
    await FinancialAuditLog.create({
      admin_user_id: req.user.id,
      action,
      entity_type: entityType,
      entity_id: String(entityId || 'unknown'),
      outcome,
      metadata: safeMetadata(metadata),
      ip_address: String(req.ip || '').slice(0, 64) || null,
      user_agent: String(req.get ? req.get('user-agent') || '' : '').slice(0, 500) || null
    });
  } catch (error) {
    // Never misreport a completed payment operation as failed because its
    // secondary audit write failed. Alert operations through server logging.
    console.error('Financial audit log write failed:', error.name || 'AuditWriteError');
  }
};

const listFinancialAuditLogs = async ({ page = 1, limit = 25, action, entityType, entityId, adminUserId, from, to } = {}) => {
  const parsedPage = Math.max(Number.parseInt(page, 10) || 1, 1);
  const parsedLimit = Math.min(Math.max(Number.parseInt(limit, 10) || 25, 1), 100);
  const where = {};
  if (action) where.action = action;
  if (entityType) where.entity_type = entityType;
  if (entityId) where.entity_id = String(entityId);
  if (adminUserId) where.admin_user_id = adminUserId;
  if (from || to) {
    where.created_at = {};
    if (from) where.created_at[Op.gte] = new Date(from);
    if (to) where.created_at[Op.lte] = new Date(to);
  }
  const result = await FinancialAuditLog.findAndCountAll({
    where,
    attributes: ['id', 'admin_user_id', 'action', 'entity_type', 'entity_id', 'outcome', 'metadata', 'ip_address', 'user_agent', 'created_at'],
    order: [['created_at', 'DESC'], ['id', 'DESC']],
    limit: parsedLimit,
    offset: (parsedPage - 1) * parsedLimit
  });
  return {
    page: parsedPage,
    limit: parsedLimit,
    total: result.count,
    total_pages: Math.ceil(result.count / parsedLimit),
    events: result.rows.map((row) => ({
      id: String(row.id),
      admin_user_id: String(row.admin_user_id),
      action: row.action,
      entity_type: row.entity_type,
      entity_id: row.entity_id,
      outcome: row.outcome,
      metadata: row.metadata,
      ip_address: row.ip_address,
      user_agent: row.user_agent,
      created_at: row.created_at
    }))
  };
};

module.exports = { recordFinancialAudit, listFinancialAuditLogs, safeMetadata };
