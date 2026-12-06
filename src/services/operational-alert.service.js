'use strict';

const crypto = require('crypto');
const { QueryTypes } = require('sequelize');
const { sequelize } = require('../config/database');
const { sendTransactionalEmail, escapeHtml } = require('../config/email');

const ALERT_COOLDOWN_MS = 15 * 60 * 1000;

const sendOperationalAlert = async ({ event, summary, errorCode } = {}) => {
  if (process.env.OPERATIONAL_ALERTS_ENABLED !== 'true') return { skipped: true, reason: 'disabled' };
  const recipient = process.env.OPERATIONAL_ALERT_EMAIL;
  if (!recipient) return { skipped: true, reason: 'recipient_not_configured' };

  const safeEvent = String(event || 'BACKEND_OPERATIONAL_ALERT').replace(/[^A-Z0-9_.-]/gi, '').slice(0, 80);
  const safeSummary = String(summary || 'A monitored backend operation failed.')
    .replace(/[\r\n\t]+/g, ' ').slice(0, 300);
  const safeCode = String(errorCode || 'UNCLASSIFIED').replace(/[^A-Z0-9_.-]/gi, '').slice(0, 80);
  const leaseToken = crypto.randomUUID();

  // Atomic database lease prevents duplicate alerts across multiple application instances.
  const claimed = await sequelize.query(
    `INSERT INTO operational_alert_states (event_key, lease_token, locked_until, created_at, updated_at)
     VALUES (:eventKey, :leaseToken, NOW() + INTERVAL '2 minutes', NOW(), NOW())
     ON CONFLICT (event_key) DO UPDATE
       SET lease_token = EXCLUDED.lease_token,
           locked_until = EXCLUDED.locked_until,
           updated_at = NOW()
     WHERE (operational_alert_states.locked_until IS NULL
          OR operational_alert_states.locked_until < NOW())
       AND (operational_alert_states.last_sent_at IS NULL
            OR operational_alert_states.last_sent_at <= NOW() - INTERVAL '15 minutes')
     RETURNING event_key`,
    { replacements: { eventKey: safeEvent, leaseToken }, type: QueryTypes.SELECT }
  );
  if (!claimed.length) return { skipped: true, reason: 'cooldown_or_in_progress' };

  try {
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
    await sendTransactionalEmail({ to: recipient, subject, textContent, htmlContent, tags: ['operational-alert', safeEvent.toLowerCase()] });
    await sequelize.query(
      `UPDATE operational_alert_states
       SET last_sent_at = NOW(), lease_token = NULL, locked_until = NULL, updated_at = NOW()
       WHERE event_key = :eventKey AND lease_token = :leaseToken`,
      { replacements: { eventKey: safeEvent, leaseToken } }
    );
    return { sent: true };
  } catch (error) {
    await sequelize.query(
      `UPDATE operational_alert_states
       SET lease_token = NULL, locked_until = NULL, updated_at = NOW()
       WHERE event_key = :eventKey AND lease_token = :leaseToken`,
      { replacements: { eventKey: safeEvent, leaseToken } }
    ).catch(() => {});
    throw error;
  }
};

module.exports = { sendOperationalAlert };
