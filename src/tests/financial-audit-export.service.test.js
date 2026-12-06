'use strict';

jest.mock('../config/database', () => ({ sequelize: { query: jest.fn() } }));
jest.mock('../services/operational-alert.service', () => ({ sendOperationalAlert: jest.fn().mockResolvedValue({ sent: true }) }));

const { sequelize } = require('../config/database');
const { deliverFinancialAuditExport, getSinkConfig, stableStringify } = require('../services/financial-audit-export.service');

describe('external financial audit export', () => {
  const originalEnv = process.env;
  beforeEach(() => {
    jest.clearAllMocks();
    process.env = {
      ...originalEnv,
      FINANCIAL_AUDIT_EXPORT_ENABLED: 'true',
      FINANCIAL_AUDIT_SINK_URL: 'https://audit-archive.example.com/v1/events',
      FINANCIAL_AUDIT_SINK_HMAC_SECRET: 'a'.repeat(48)
    };
    global.fetch = jest.fn();
  });
  afterAll(() => { process.env = originalEnv; });

  test('requires HTTPS, a hostname and a strong HMAC secret', () => {
    expect(() => getSinkConfig()).not.toThrow();
    process.env.FINANCIAL_AUDIT_SINK_URL = 'http://audit.example.com';
    expect(() => getSinkConfig()).toThrow('FINANCIAL_AUDIT_SINK_URL_INVALID');
    process.env.FINANCIAL_AUDIT_SINK_URL = 'https://localhost/events';
    expect(() => getSinkConfig()).toThrow('FINANCIAL_AUDIT_SINK_URL_INVALID');
    process.env.FINANCIAL_AUDIT_SINK_URL = 'https://audit.example.com/events';
    process.env.FINANCIAL_AUDIT_SINK_HMAC_SECRET = 'short';
    expect(() => getSinkConfig()).toThrow('FINANCIAL_AUDIT_SINK_CONFIGURATION_INVALID');
  });

  test('serializes JSON deterministically', () => {
    expect(stableStringify({ z: 1, a: { y: 2, x: 3 } })).toBe('{"a":{"x":3,"y":2},"z":1}');
  });

  test('returns failed export references and queue age without exposing audit payloads', async () => {
    sequelize.query
      .mockResolvedValueOnce([{ status: 'FAILED', count: 1 }, { status: 'PENDING', count: 2 }])
      .mockResolvedValueOnce([{ age_seconds: 420 }])
      .mockResolvedValueOnce([{ audit_log_id: '99', attempts: 12, last_error_code: 'Error', created_at: new Date() }]);
    const result = await require('../services/financial-audit-export.service').getFinancialAuditExportHealth();
    expect(result.counts).toMatchObject({ FAILED: 1, PENDING: 2 });
    expect(result.oldest_pending_age_seconds).toBe(420);
    expect(result.recent_failed).toEqual([expect.objectContaining({ audit_log_id: '99', attempts: 12, last_error_code: 'Error' })]);
    expect(JSON.stringify(result)).not.toContain('event_payload');
  });

  test('does not access storage while disabled', async () => {
    process.env.FINANCIAL_AUDIT_EXPORT_ENABLED = 'false';
    await expect(deliverFinancialAuditExport()).resolves.toEqual({ skipped: true, reason: 'disabled' });
    expect(sequelize.query).not.toHaveBeenCalled();
  });

  test('sends signed, idempotent audit event and marks it delivered', async () => {
    sequelize.query
      .mockResolvedValueOnce([{ audit_log_id: '42' }])
      .mockResolvedValueOnce([{ audit_log_id: '42', event_payload: { id: '42', action: 'REFUND_APPROVED' }, attempts: 1 }])
      .mockResolvedValueOnce([]);
    global.fetch.mockResolvedValue({ ok: true, status: 200 });
    const result = await deliverFinancialAuditExport();
    expect(result.delivered).toBe(1);
    const request = global.fetch.mock.calls[0][1];
    expect(request.headers['idempotency-key']).toBe('officialbam-financial-audit-42');
    expect(request.headers['x-obc-signature']).toMatch(/^sha256=[a-f0-9]{64}$/);
    expect(request.headers['x-obc-payload-sha256']).toMatch(/^[a-f0-9]{64}$/);
    expect(request.redirect).toBe('error');
    expect(sequelize.query).toHaveBeenCalledTimes(3);
  });

  test('allows an administrator retry only for a failed archive record', async () => {
    sequelize.query
      .mockResolvedValueOnce([{ status: 'FAILED' }])
      .mockResolvedValueOnce([{ audit_log_id: '42' }]);
    await expect(require('../services/financial-audit-export.service').retryFailedFinancialAuditExport({ auditLogId: '42' }))
      .resolves.toEqual({ audit_log_id: '42', status: 'PENDING' });
    expect(sequelize.query).toHaveBeenCalledTimes(2);
    expect(sequelize.query.mock.calls[1][0]).toContain("status = 'FAILED'");
  });

  test('refuses retry for non-failed or malformed audit export identifiers', async () => {
    await expect(require('../services/financial-audit-export.service').retryFailedFinancialAuditExport({ auditLogId: 'not-an-id' }))
      .rejects.toThrow('INVALID_AUDIT_LOG_ID');
    sequelize.query.mockResolvedValueOnce([{ status: 'PENDING' }]);
    await expect(require('../services/financial-audit-export.service').retryFailedFinancialAuditExport({ auditLogId: '42' }))
      .rejects.toMatchObject({ statusCode: 409 });
  });

  test('retries archive errors without exposing payload data', async () => {
    sequelize.query
      .mockResolvedValueOnce([{ audit_log_id: '42' }])
      .mockResolvedValueOnce([{ audit_log_id: '42', event_payload: { id: '42', secret: 'must-not-be-logged' }, attempts: 1 }])
      .mockResolvedValueOnce([]);
    global.fetch.mockResolvedValue({ ok: false, status: 503 });
    const result = await deliverFinancialAuditExport();
    expect(result.results[0].delivered).toBe(false);
    const retrySql = sequelize.query.mock.calls[2][0];
    expect(retrySql).toContain('next_attempt_at');
    expect(JSON.stringify(result)).not.toContain('must-not-be-logged');
  });
});
