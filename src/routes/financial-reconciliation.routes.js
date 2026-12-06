'use strict';

const express = require('express');
const controller = require('../controllers/financial-reconciliation.controller');
const { authenticate, authorize } = require('../middleware/auth.middleware');
const { requireRecentAdminMfa } = require('../middleware/require-admin-mfa.middleware');

const router = express.Router();
const adminOnly = [authenticate, authorize('ADMIN', 'FINANCE_ADMIN', 'SUPER_ADMIN'), requireRecentAdminMfa];
const financeOnly = [authenticate, authorize('FINANCE_ADMIN', 'SUPER_ADMIN'), requireRecentAdminMfa];

router.get('/admin/dashboard', ...adminOnly, controller.dashboard);
router.get('/admin/audit-logs', ...adminOnly, controller.auditLogs);
router.get('/admin/audit-outbox', ...adminOnly, controller.auditOutbox);
router.get('/admin/notification-outbox', ...adminOnly, controller.notificationOutbox);
router.get('/admin/email-notification-outbox', ...adminOnly, controller.emailNotificationOutbox);
router.get('/admin/webhook-inbox', ...adminOnly, controller.webhookInbox);
router.get('/admin/financial-audit-export', ...adminOnly, controller.auditExport);
router.get('/admin/summary', ...adminOnly, controller.summary);
router.get('/admin/ledger-transactions', ...adminOnly, controller.transactions);
router.get('/admin/exceptions', ...adminOnly, controller.exceptions);
router.post('/admin/payments/:reference/reconcile', ...financeOnly, controller.reconcilePayment);
router.post('/admin/financial-audit-export/:auditLogId/retry', ...financeOnly, controller.retryAuditExport);

module.exports = router;
