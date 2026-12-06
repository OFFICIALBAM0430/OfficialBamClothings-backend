'use strict';

const service = require('../services/financial-reconciliation.service');
const auditService = require('../services/financial-audit.service');
const auditOutboxService = require('../services/financial-audit-outbox.service');
const notificationOutboxService = require('../services/notification-outbox.service');
const emailNotificationOutboxService = require('../services/email-notification-outbox.service');
const webhookInboxService = require('../services/webhook-inbox.service');
const auditExportService = require('../services/financial-audit-export.service');
const paystackService = require('../services/paystack.service');

const summary = async (req, res, next) => {
  try {
    const data = await service.getSummary({
      from: req.query.from,
      to: req.query.to,
      currency: req.query.currency
    });
    return res.status(200).json({ success: true, data });
  } catch (error) { return next(error); }
};

const transactions = async (req, res, next) => {
  try {
    const data = await service.listLedgerTransactions({
      from: req.query.from,
      to: req.query.to,
      currency: req.query.currency,
      page: req.query.page,
      limit: req.query.limit
    });
    return res.status(200).json({ success: true, data });
  } catch (error) { return next(error); }
};


const exceptions = async (req, res, next) => {
  try {
    const data = await service.getOperationalExceptions();
    return res.status(200).json({ success: true, data });
  } catch (error) { return next(error); }
};

const dashboard = async (req, res, next) => {
  try {
    const data = await service.getAdminDashboard();
    return res.status(200).json({ success: true, data });
  } catch (error) { return next(error); }
};


const auditOutbox = async (req, res, next) => {
  try {
    const data = await auditOutboxService.getFinancialAuditOutboxHealth({ failedLimit: req.query.limit });
    return res.status(200).json({ success: true, data });
  } catch (error) { return next(error); }
};

const notificationOutbox = async (req, res, next) => {
  try {
    const data = await notificationOutboxService.getNotificationOutboxHealth();
    return res.status(200).json({ success: true, data });
  } catch (error) { return next(error); }
};

const emailNotificationOutbox = async (req, res, next) => {
  try {
    const data = await emailNotificationOutboxService.getEmailNotificationOutboxHealth();
    return res.status(200).json({ success: true, data });
  } catch (error) { return next(error); }
};

const webhookInbox = async (req, res, next) => {
  try {
    const data = await webhookInboxService.getWebhookInboxHealth();
    return res.status(200).json({ success: true, data });
  } catch (error) { return next(error); }
};

const retryAuditExport = async (req, res, next) => {
  try {
    const data = await auditExportService.retryFailedFinancialAuditExport({ auditLogId: req.params.auditLogId });
    await auditService.recordFinancialAudit({
      req, action: 'FINANCIAL_AUDIT_EXPORT_RETRY', entityType: 'FINANCIAL_AUDIT_EXPORT',
      entityId: data.audit_log_id, outcome: 'SUCCESS',
      metadata: { status: 'PENDING', reason_code: 'ADMIN_RETRY' }
    });
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return next(error);
  }
};

const reconcilePayment = async (req, res, next) => {
  const reference = String(req.params.reference || '');
  if (!/^[A-Za-z0-9.=_-]{1,120}$/.test(reference)) {
    return res.status(400).json({ success: false, message: 'Invalid payment reference.' });
  }
  try {
    const data = await paystackService.verifyAndRecordPayment({ reference });
    await auditService.recordFinancialAudit({
      req, action: 'PAYMENT_PROVIDER_RECONCILIATION', entityType: 'PAYMENT',
      entityId: reference, outcome: data.paid ? 'SUCCESS' : 'PENDING',
      metadata: { status: data.status, reason_code: 'ADMIN_RECONCILIATION' }
    });
    return res.status(200).json({ success: true, data });
  } catch (error) {
    await auditService.recordFinancialAudit({
      req, action: 'PAYMENT_PROVIDER_RECONCILIATION', entityType: 'PAYMENT',
      entityId: reference, outcome: 'FAILED',
      metadata: { reason_code: error.name || 'RECONCILIATION_ERROR' }
    });
    return next(error);
  }
};

const auditExport = async (req, res, next) => {
  try {
    const data = await auditExportService.getFinancialAuditExportHealth();
    return res.status(200).json({ success: true, data });
  } catch (error) { return next(error); }
};

const auditLogs = async (req, res, next) => {
  try {
    const { page, limit, action, entity_type: entityType, entity_id: entityId, admin_user_id: adminUserId, from, to } = req.query;
    if (action && !/^[A-Z_]{3,80}$/.test(action)) return res.status(400).json({ success: false, message: 'Invalid audit action filter.' });
    if (entityType && !/^[A-Z_]{2,40}$/.test(entityType)) return res.status(400).json({ success: false, message: 'Invalid entity type filter.' });
    if (from && Number.isNaN(Date.parse(from))) return res.status(400).json({ success: false, message: 'Invalid from date.' });
    if (to && Number.isNaN(Date.parse(to))) return res.status(400).json({ success: false, message: 'Invalid to date.' });
    if (from && to && new Date(from) > new Date(to)) return res.status(400).json({ success: false, message: 'From date cannot be later than to date.' });
    const data = await auditService.listFinancialAuditLogs({ page, limit, action, entityType, entityId, adminUserId, from, to });
    return res.status(200).json({ success: true, data });
  } catch (error) { return next(error); }
};

module.exports = { summary, transactions, exceptions, dashboard, auditLogs, auditOutbox, notificationOutbox, emailNotificationOutbox, webhookInbox, auditExport, retryAuditExport, reconcilePayment };

