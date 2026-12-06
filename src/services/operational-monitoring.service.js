'use strict';

const { sequelize } = require('../config/database');
const { sendOperationalAlert } = require('./operational-alert.service');
const { getWebhookInboxHealth } = require('./webhook-inbox.service');
const { getFinancialAuditOutboxHealth } = require('./financial-audit-outbox.service');
const { getNotificationOutboxHealth } = require('./notification-outbox.service');
const { getEmailNotificationOutboxHealth } = require('./email-notification-outbox.service');
const { getOperationalExceptions } = require('./financial-reconciliation.service');
const { getFinancialAuditExportHealth } = require('./financial-audit-export.service');

const STALE_AFTER_SECONDS = 5 * 60;

const inspectQueue = async ({ name, pendingCount, failedCount, pendingAge }) => {
  if (Number(failedCount) > 0) {
    await sendOperationalAlert({
      event: `${name}_EVENTS_FAILED`,
      summary: `${name} queue reports ${Number(failedCount)} failed item(s).`,
      errorCode: 'QUEUE_ITEMS_FAILED'
    });
  }
  if (Number(pendingCount) > 0 && Number(pendingAge) >= STALE_AFTER_SECONDS) {
    await sendOperationalAlert({
      event: `${name}_QUEUE_BACKLOG`,
      summary: `${name} queue has ${Number(pendingCount)} pending item(s); oldest is ${Math.floor(Number(pendingAge) / 60)} minute(s) old.`,
      errorCode: 'QUEUE_BACKLOG'
    });
  }
};

const sumWebhookCounts = (counts, status) => Object.values(counts || {})
  .reduce((total, provider) => total + (Number(provider[status]) || 0), 0);

const runOperationalMonitoring = async () => {
  if (process.env.OPERATIONAL_ALERTS_ENABLED !== 'true') return { skipped: true };

  try {
    await sequelize.authenticate();
  } catch (error) {
    await sendOperationalAlert({
      event: 'DATABASE_UNAVAILABLE',
      summary: 'The application could not authenticate to PostgreSQL. Queue and financial exception checks were skipped.',
      errorCode: error && error.name ? error.name : 'DATABASE_CONNECTION_ERROR'
    }).catch((alertError) => console.error('Database outage alert delivery failed:', alertError.name));
    return { checks: 1, failures: 1, database_available: false };
  }

  const checks = [];
  if (process.env.WEBHOOK_INBOX_ENABLED === 'true') {
    checks.push((async () => {
      const health = await getWebhookInboxHealth();
      await inspectQueue({
        name: 'WEBHOOK_INBOX',
        pendingCount: sumWebhookCounts(health.counts, 'PENDING') + sumWebhookCounts(health.counts, 'PROCESSING'),
        failedCount: sumWebhookCounts(health.counts, 'FAILED'),
        pendingAge: health.oldest_pending ? health.oldest_pending.age_seconds : 0
      });
    })());
  }
  if (process.env.FINANCIAL_AUDIT_OUTBOX_ENABLED === 'true') {
    checks.push((async () => {
      const health = await getFinancialAuditOutboxHealth();
      await inspectQueue({ name: 'FINANCIAL_AUDIT_OUTBOX', pendingCount: health.counts.PENDING, failedCount: health.counts.FAILED, pendingAge: health.oldest_pending_age_seconds });
    })());
  }
  if (process.env.NOTIFICATION_OUTBOX_ENABLED === 'true') {
    checks.push((async () => {
      const health = await getNotificationOutboxHealth();
      await inspectQueue({ name: 'NOTIFICATION_OUTBOX', pendingCount: health.counts.PENDING, failedCount: health.counts.FAILED, pendingAge: health.oldest_pending_age_seconds });
    })());
  }
  if (process.env.EMAIL_NOTIFICATION_OUTBOX_ENABLED === 'true') {
    checks.push((async () => {
      const health = await getEmailNotificationOutboxHealth();
      await inspectQueue({ name: 'EMAIL_NOTIFICATION_OUTBOX', pendingCount: health.counts.PENDING + Number(health.stale_processing_count || 0), failedCount: health.counts.FAILED, pendingAge: Math.max(Number(health.oldest_pending_age_seconds || 0), Number(health.oldest_stale_processing_age_seconds || 0)) });
    })());
  }

  if (process.env.FINANCIAL_AUDIT_EXPORT_ENABLED === 'true') {
    checks.push((async () => {
      const health = await getFinancialAuditExportHealth();
      await inspectQueue({ name: 'FINANCIAL_AUDIT_EXPORT', pendingCount: health.counts.PENDING + health.counts.PROCESSING, failedCount: health.counts.FAILED, pendingAge: health.oldest_pending_age_seconds });
    })());
  }

  // Finance exception snapshots expose only counts and event categories to alerts;
  // record identifiers, customer information and bank details are never emailed.
  checks.push((async () => {
    const snapshot = await getOperationalExceptions();
    const { counts } = snapshot;
    if (counts.payments > 0) await sendOperationalAlert({
      event: 'PAYMENT_RECONCILIATION_REQUIRED',
      summary: `${counts.payments} payment(s) require manual reconciliation.`,
      errorCode: 'PAYMENT_OUTCOME_UNCERTAIN'
    });
    if (counts.refunds > 0) await sendOperationalAlert({
      event: 'REFUND_RECONCILIATION_REQUIRED',
      summary: `${counts.refunds} refund(s) require manual reconciliation.`,
      errorCode: 'REFUND_OUTCOME_UNCERTAIN'
    });
    if (counts.supplier_payouts > 0) await sendOperationalAlert({
      event: 'SUPPLIER_TRANSFER_RECONCILIATION_REQUIRED',
      summary: `${counts.supplier_payouts} supplier payout(s) require manual reconciliation.`,
      errorCode: 'SUPPLIER_TRANSFER_OUTCOME_UNCERTAIN'
    });
  })());

  const settled = await Promise.allSettled(checks);
  const failures = settled.filter((item) => item.status === 'rejected');
  for (const failure of failures) {
    await sendOperationalAlert({
      event: 'OPERATIONAL_MONITORING_CHECK_FAILED',
      summary: 'A backend queue or financial exception health check could not complete.',
      errorCode: failure.reason && failure.reason.name ? failure.reason.name : 'MONITORING_CHECK_ERROR'
    }).catch((error) => console.error('Operational monitoring alert failed:', error.name));
  }
  return { checks: settled.length + 1, failures: failures.length, database_available: true };
};

module.exports = { runOperationalMonitoring, inspectQueue, sumWebhookCounts };
