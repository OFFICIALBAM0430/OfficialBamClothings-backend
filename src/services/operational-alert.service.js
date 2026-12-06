'use strict';

const crypto = require('crypto');
const { QueryTypes } = require('sequelize');
const { sequelize } = require('../config/database');
const { sendTransactionalEmail, escapeHtml } = require('../config/email');

const FALLBACK_COOLDOWN_MS = 15 * 60 * 1000;
const fallbackSentAt = new Map();
const fallbackInFlight = new Set();

const buildPayload = ({ event, summary, errorCode }) => {
  const safeEvent = String(event || 'BACKEND_OPERATIONAL_ALERT').replace(/[^A-Z0-9_.-]/gi, '').slice(0, 80) || 'BACKEND_OPERATIONAL_ALERT';
  const safeSummary = String(summary || 'A monitored backend operation failed.')
    .replace(/[\r\n\t]+/g, ' ').slice(0, 300);
  const safeCode = String(errorCode || 'UNCLASSIFIED').replace(/[^A-Z0-9_.-]/gi, '').slice(0, 80) || 'UNCLASSIFIED';
  const environment = String(process.env.NODE_ENV || 'unknown').slice(0, 30);
  const subject = '[OfficialBamClothings] Backend operational alert';
  const textContent = [
    'OfficialBamClothings backend operational alert',
    `Event: ${safeEvent}`,
    `Summary: ${safeSummary}`,
    `Error code: ${safeCode}`,
    `Environment: ${environment}`,
    'This alert intentionally excludes stack traces, request data, customer details and secrets.'
  ].join('\n');
  const htmlContent = `<!doctype html><html><body style="font-family:Arial,sans-serif;color:#101F3D"><h2>OfficialBamClothings backend alert</h2><p><strong>Event:</strong> ${escapeHtml(safeEvent)}</p><p><strong>Summary:</strong> ${escapeHtml(safeSummary)}</p><p><strong>Error code:</strong> ${escapeHtml(safeCode)}</p><p><strong>Environment:</strong> ${escapeHtml(environment)}</p><p>This alert excludes stack traces, request data, customer details and secrets.</p></body></html>`;
  return { safeEvent, subject, textContent, htmlContent };
};

const sendFallbackAlert = async (payload, recipient) => {
  const lastSent = fallbackSentAt.get(payload.safeEvent) || 0;
  if (Date.now() - lastSent < FALLBACK_COOLDOWN_MS) {
    return { skipped: true, reason: 'fallback_cooldown' };
  }
  if (fallbackInFlight.has(payload.safeEvent)) return { skipped: true, reason: 'fallback_in_progress' };
  fallbackInFlight.add(payload.safeEvent);
  try {
    await sendTransactionalEmail({
      to: recipient,
      subject: payload.subject,
      textContent: payload.textContent,
      htmlContent: payload.htmlContent,
      tags: ['operational-alert', 'database-fallback', payload.safeEvent.toLowerCase()]
    });
    fallbackSentAt.set(payload.safeEvent, Date.now());
    return { sent: true, fallback: true };
  } finally {
    fallbackInFlight.delete(payload.safeEvent);
  }
};

const sendOperationalAlert = async ({ event, summary, errorCode } = {}) => {
  if (process.env.OPERATIONAL_ALERTS_ENABLED !== 'true') return { skipped: true, reason: 'disabled' };
  const recipient = process.env.OPERATIONAL_ALERT_EMAIL;
  if (!recipient) return { skipped: true, reason: 'recipient_not_configured' };

  const payload = buildPayload({ event, summary, errorCode });
  const leaseToken = crypto.randomUUID();

  try {
    // Atomic database lease prevents duplicate alerts across application instances.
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
      { replacements: { eventKey: payload.safeEvent, leaseToken }, type: QueryTypes.SELECT }
    );
    if (!claimed.length) return { skipped: true, reason: 'cooldown_or_in_progress' };
  } catch (databaseError) {
    // Database-down alerts must not depend on the database. This process-local
    // fallback is intentionally limited to outage scenarios; normal alerts use
    // the shared PostgreSQL lease to coordinate across replicas.
    return sendFallbackAlert(payload, recipient);
  }

  try {
    await sendTransactionalEmail({
      to: recipient,
      subject: payload.subject,
      textContent: payload.textContent,
      htmlContent: payload.htmlContent,
      tags: ['operational-alert', payload.safeEvent.toLowerCase()]
    });
    await sequelize.query(
      `UPDATE operational_alert_states
       SET last_sent_at = NOW(), lease_token = NULL, locked_until = NULL, updated_at = NOW()
       WHERE event_key = :eventKey AND lease_token = :leaseToken`,
      { replacements: { eventKey: payload.safeEvent, leaseToken } }
    );
    return { sent: true };
  } catch (error) {
    await sequelize.query(
      `UPDATE operational_alert_states
       SET lease_token = NULL, locked_until = NULL, updated_at = NOW()
       WHERE event_key = :eventKey AND lease_token = :leaseToken`,
      { replacements: { eventKey: payload.safeEvent, leaseToken } }
    ).catch(() => {});
    throw error;
  }
};

module.exports = { sendOperationalAlert };
