'use strict';

const crypto = require('crypto');
const net = require('net');
const { QueryTypes } = require('sequelize');
const { sequelize } = require('../config/database');
const { sendOperationalAlert } = require('./operational-alert.service');

const MAX_ATTEMPTS = 12;
const LEASE_MS = 2 * 60 * 1000;

const getSinkConfig = () => {
  const rawUrl = process.env.FINANCIAL_AUDIT_SINK_URL;
  const secret = process.env.FINANCIAL_AUDIT_SINK_HMAC_SECRET;
  if (!rawUrl || !secret || Buffer.byteLength(secret, 'utf8') < 32) {
    throw new Error('FINANCIAL_AUDIT_SINK_CONFIGURATION_INVALID');
  }
  const url = new URL(rawUrl);
  const hostname = url.hostname.toLowerCase();
  if (url.protocol !== 'https:' || url.username || url.password || url.hash ||
      net.isIP(hostname) || hostname === 'localhost' || hostname.endsWith('.localhost') ||
      hostname.endsWith('.local')) {
    throw new Error('FINANCIAL_AUDIT_SINK_URL_INVALID');
  }
  return { url: url.toString(), secret };
};

const stableStringify = (value) => {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`).join(',')}}`;
  }
  return JSON.stringify(value);
};

const deliverFinancialAuditExport = async ({ limit = 25 } = {}) => {
  if (process.env.FINANCIAL_AUDIT_EXPORT_ENABLED !== 'true') return { skipped: true, reason: 'disabled' };
  const config = getSinkConfig();
  const batchLimit = Math.min(Math.max(Number.parseInt(limit, 10) || 25, 1), 100);
  const candidates = await sequelize.query(
    `SELECT audit_log_id
     FROM financial_audit_export_outbox
     WHERE ((status = 'PENDING' AND next_attempt_at <= NOW())
        OR (status = 'PROCESSING' AND locked_until <= NOW()))
     ORDER BY audit_log_id ASC
     LIMIT :limit`,
    { replacements: { limit: batchLimit }, type: QueryTypes.SELECT }
  );

  const results = [];
  for (const candidate of candidates) {
    const lockToken = crypto.randomUUID();
    const claimed = await sequelize.query(
      `UPDATE financial_audit_export_outbox
       SET status = 'PROCESSING', lock_token = :lockToken,
           locked_until = NOW() + INTERVAL '2 minutes',
           attempts = attempts + 1, updated_at = NOW()
       WHERE audit_log_id = :auditLogId
         AND ((status = 'PENDING' AND next_attempt_at <= NOW())
           OR (status = 'PROCESSING' AND locked_until <= NOW()))
       RETURNING audit_log_id, event_payload, attempts`,
      { replacements: { auditLogId: candidate.audit_log_id, lockToken }, type: QueryTypes.SELECT }
    );
    if (!claimed.length) continue;

    const row = claimed[0];
    try {
      const body = stableStringify(row.event_payload);
      const digest = crypto.createHash('sha256').update(body).digest('hex');
      const signature = crypto.createHmac('sha256', config.secret).update(body).digest('hex');
      const response = await fetch(config.url, {
        method: 'POST',
        redirect: 'error',
        headers: {
          'content-type': 'application/json',
          'x-obc-signature': `sha256=${signature}`,
          'x-obc-payload-sha256': digest,
          'idempotency-key': `officialbam-financial-audit-${row.audit_log_id}`
        },
        body,
        signal: AbortSignal.timeout(15000)
      });
      if (!response.ok) {
        const error = new Error('FINANCIAL_AUDIT_SINK_REJECTED');
        error.providerStatus = response.status;
        throw error;
      }
      await sequelize.query(
        `UPDATE financial_audit_export_outbox
         SET status = 'DELIVERED', payload_sha256 = :digest,
             delivered_at = NOW(), locked_until = NULL, lock_token = NULL,
             last_error_code = NULL, updated_at = NOW()
         WHERE audit_log_id = :auditLogId AND lock_token = :lockToken`,
        { replacements: { digest, auditLogId: row.audit_log_id, lockToken } }
      );
      results.push({ audit_log_id: String(row.audit_log_id), delivered: true });
    } catch (error) {
      const attempts = Number(row.attempts) || 1;
      const terminal = attempts >= MAX_ATTEMPTS;
      const delaySeconds = Math.min(3600, 2 ** Math.min(attempts, 12));
      await sequelize.query(
        `UPDATE financial_audit_export_outbox
         SET status = :status, next_attempt_at = NOW() + (:delaySeconds * INTERVAL '1 second'),
             locked_until = NULL, lock_token = NULL,
             last_error_code = :errorCode, updated_at = NOW()
         WHERE audit_log_id = :auditLogId AND lock_token = :lockToken`,
        {
          replacements: {
            status: terminal ? 'FAILED' : 'PENDING',
            delaySeconds,
            errorCode: String(error.name || 'AUDIT_EXPORT_ERROR').replace(/[^A-Z0-9_.-]/gi, '').slice(0, 80),
            auditLogId: row.audit_log_id,
            lockToken
          }
        }
      );
      if (terminal) {
        await sendOperationalAlert({
          event: 'FINANCIAL_AUDIT_EXPORT_FAILED',
          summary: 'A financial audit record exhausted its external archive delivery attempts.',
          errorCode: 'AUDIT_EXPORT_RETRIES_EXHAUSTED'
        }).catch((alertError) => console.error('Financial audit export alert failed:', alertError.name));
      }
      results.push({ audit_log_id: String(row.audit_log_id), delivered: false });
    }
  }
  return { examined: candidates.length, delivered: results.filter((item) => item.delivered).length, results };
};

const retryFailedFinancialAuditExport = async ({ auditLogId } = {}) => {
  if (!/^\d+$/.test(String(auditLogId || ''))) throw new Error('INVALID_AUDIT_LOG_ID');
  const existing = await sequelize.query(
    'SELECT status FROM financial_audit_export_outbox WHERE audit_log_id = :auditLogId',
    { replacements: { auditLogId: String(auditLogId) }, type: QueryTypes.SELECT }
  );
  if (!existing.length) throw Object.assign(new Error('Financial audit export record not found.'), { statusCode: 404 });
  if (existing[0].status !== 'FAILED') throw Object.assign(new Error('Only failed audit export records can be manually retried.'), { statusCode: 409 });
  const updated = await sequelize.query(
    `UPDATE financial_audit_export_outbox
     SET status = 'PENDING', attempts = 0, next_attempt_at = NOW(),
         locked_until = NULL, lock_token = NULL, last_error_code = NULL, updated_at = NOW()
     WHERE audit_log_id = :auditLogId AND status = 'FAILED'
     RETURNING audit_log_id`,
    { replacements: { auditLogId: String(auditLogId) }, type: QueryTypes.SELECT }
  );
  if (!updated.length) throw Object.assign(new Error('Audit export status changed; refresh the record before retrying.'), { statusCode: 409 });
  return { audit_log_id: String(auditLogId), status: 'PENDING' };
};

const getFinancialAuditExportHealth = async () => {
  const grouped = await sequelize.query(
    'SELECT status, COUNT(*)::integer AS count FROM financial_audit_export_outbox GROUP BY status',
    { type: QueryTypes.SELECT }
  );
  const counts = { PENDING: 0, PROCESSING: 0, DELIVERED: 0, FAILED: 0 };
  for (const row of grouped) counts[row.status] = Number(row.count) || 0;
  const [oldest, recentFailed] = await Promise.all([
    sequelize.query(
      "SELECT EXTRACT(EPOCH FROM (NOW() - MIN(created_at)))::integer AS age_seconds FROM financial_audit_export_outbox WHERE status IN ('PENDING', 'PROCESSING')",
      { type: QueryTypes.SELECT }
    ),
    sequelize.query(
      'SELECT audit_log_id, attempts, last_error_code, created_at FROM financial_audit_export_outbox WHERE status = \'FAILED\' ORDER BY created_at DESC LIMIT 20',
      { type: QueryTypes.SELECT }
    )
  ]);
  return {
    counts,
    oldest_pending_age_seconds: oldest[0] && oldest[0].age_seconds !== null ? Number(oldest[0].age_seconds) : null,
    recent_failed: recentFailed.map((row) => ({ audit_log_id: String(row.audit_log_id), attempts: Number(row.attempts), last_error_code: row.last_error_code, created_at: row.created_at }))
  };
};

module.exports = { deliverFinancialAuditExport, retryFailedFinancialAuditExport, getFinancialAuditExportHealth, getSinkConfig, stableStringify };
