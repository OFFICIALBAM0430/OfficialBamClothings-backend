'use strict';

const { sendTransactionalEmail, escapeHtml } = require('../config/email');

const ALERT_COOLDOWN_MS = 15 * 60 * 1000;
const lastSentAt = new Map();

const sendOperationalAlert = async ({ event, summary, errorCode } = {}) => {
  if (process.env.OPERATIONAL_ALERTS_ENABLED !== 'true') return { skipped: true, reason: 'disabled' };
  const recipient = process.env.OPERATIONAL_ALERT_EMAIL;
  if (!recipient) return { skipped: true, reason: 'recipient_not_configured' };

  const safeEvent = String(event || 'BACKEND_OPERATIONAL_ALERT').replace(/[^A-Z0-9_.-]/gi, '').slice(0, 80);
  const now = Date.now();
  const previous = lastSentAt.get(safeEvent) || 0;
  if (now - previous < ALERT_COOLDOWN_MS) return { skipped: true, reason: 'cooldown' };

  const safeSummary = String(summary || 'A monitored backend operation failed.')
    .replace(/[\r\n\t]+/g, ' ').slice(0, 300);
  const safeCode = String(errorCode || 'UNCLASSIFIED').replace(/[^A-Z0-9_.-]/gi, '').slice(0, 80);
  const subject = '[OfficialBamClothings] Backend operational alert';
  const textContent = [
    'OfficialBamClothings backend operational alert',
    `Event: ${safeEvent}`,
    `Summary: ${safeSummary}`,
    `Error code: ${safeCode}`,
    `Environment: ${String(process.env.NODE_ENV || 'unknown').slice(0, 30)}`,
    'This alert intentionally excludes stack traces, request data, customer details and secrets.'
  ].join('\n');
  const htmlContent = `<!doctype html><html><body style="font-family:Arial,sans-serif;color:#101F3D"><h2>OfficialBamClothings backend alert</h2><p><strong>Event:</strong> ${escapeHtml(safeEvent)}</p><p><strong>Summary:</strong> ${escapeHtml(safeSummary)}</p><p><strong>Error code:</strong> ${escapeHtml(safeCode)}</p><p><strong>Environment:</strong> ${escapeHtml(process.env.NODE_ENV || 'unknown')}</p><p>This alert excludes stack traces, request data, customer details and secrets.</p></body></html>`;

  // Set cooldown only after provider acceptance; failed sends can be retried on the next worker cycle.
  await sendTransactionalEmail({
    to: recipient,
    subject,
    textContent,
    htmlContent,
    tags: ['operational-alert', safeEvent.toLowerCase()]
  });
  lastSentAt.set(safeEvent, now);
  return { sent: true };
};

module.exports = { sendOperationalAlert };
