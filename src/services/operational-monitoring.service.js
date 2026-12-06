'use strict';

const { sendOperationalAlert } = require('./operational-alert.service');
const { getWebhookInboxHealth } = require('./webhook-inbox.service');
const { getFinancialAuditOutboxHealth } = require('./financial-audit-outbox.service');
const { getNotificationOutboxHealth } = require('./notification-outbox.service');
const { getEmailNotificationOutboxHealth } = require('./email-notification-outbox.service');

const STALE_AFTER_SECONDS = 5 * 60;

const inspectQueue = async ({ name, health, pendingCount, failedCount, pendingAge }) => {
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
  const checks = [];
  if (process.env.WEBHOOK_INBOX_ENABLED === 'true') {
    checks.push((async () => {
      const health = await getWebhookInboxHealth();
      await inspectQueue({
        name: 'WEBHOOK_INBOX', health,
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
      await inspectQueue({ name: 'EMAIL_NOTIFICATION_OUTBOX', pendingCount: health.counts.PENDING, failedCount: health.counts.FAILED, pendingAge: health.oldest_pending_age_seconds });
    })());
  }
  const settled = await Promise.allSettled(checks);
  const failures = settled.filter((item) => item.status === 'rejected');
  for (const failure of failures) {
    await sendOperationalAlert({
      event: 'OPERATIONAL_MONITORING_CHECK_FAILED',
      summary: 'A backend queue health check could not complete.',
      errorCode: failure.reason && failure.reason.name ? failure.reason.name : 'MONITORING_CHECK_ERROR'
    }).catch((error) => console.error('Operational monitoring alert failed:', error.name));
  }
  return { checks: settled.length, failures: failures.length };
};

module.exports = { runOperationalMonitoring, inspectQueue, sumWebhookCounts };
