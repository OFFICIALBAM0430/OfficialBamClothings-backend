'use strict';

const { QueryTypes } = require('sequelize');

const enabled = process.env.RUN_POSTGRES_INTEGRATION_TESTS === 'true';
const describePostgres = enabled ? describe : describe.skip;

describePostgres('PostgreSQL production-control integration', () => {
  let sequelize;
  let WebhookEvent;
  let FinancialAuditLog;
  let Role;
  let User;
  let PostgresRateLimitStore;

  beforeAll(() => {
    ({ sequelize } = require('../../config/database'));
    ({ WebhookEvent, FinancialAuditLog, Role, User } = require('../../models'));
    PostgresRateLimitStore = require('../../middleware/postgres-rate-limit.store');
    process.env.RATE_LIMIT_KEY_SECRET = process.env.RATE_LIMIT_KEY_SECRET || 'integration-only-rate-limit-secret';
  });

  afterAll(async () => {
    if (sequelize) await sequelize.close();
  });

  test('persists one webhook event per provider and exact payload hash', async () => {
    const eventKey = require('crypto').randomBytes(32).toString('hex');
    const defaults = {
      provider: 'PAYSTACK',
      event_type: 'charge.success',
      event_key: eventKey,
      payload_hash: eventKey,
      payload: { event: 'charge.success', data: { reference: 'integration-reference' } },
      status: 'PENDING',
      next_attempt_at: new Date()
    };
    const [first, firstCreated] = await WebhookEvent.findOrCreate({
      where: { provider: 'PAYSTACK', event_key: eventKey },
      defaults
    });
    const [second, secondCreated] = await WebhookEvent.findOrCreate({
      where: { provider: 'PAYSTACK', event_key: eventKey },
      defaults
    });

    expect(firstCreated).toBe(true);
    expect(secondCreated).toBe(false);
    expect(String(first.id)).toBe(String(second.id));
    await WebhookEvent.destroy({ where: { id: first.id } });
  });

  test('increments shared PostgreSQL rate limits atomically across concurrent requests', async () => {
    const store = new PostgresRateLimitStore('integration');
    store.init({ windowMs: 60000 });
    const key = 'integration-' + require('crypto').randomBytes(12).toString('hex');
    const results = await Promise.all(Array.from({ length: 12 }, () => store.increment(key)));
    expect(results.map((item) => item.totalHits).sort((a, b) => a - b))
      .toEqual(Array.from({ length: 12 }, (_, index) => index + 1));
    await store.resetKey(key);
  });

  test('blocks direct SQL updates and deletes against financial audit records', async () => {
    const role = await Role.findOne({ where: { name: 'CUSTOMER' } });
    if (!role) throw new Error('Expected CUSTOMER role seed from identity migration.');
    const user = await User.create({
      role_id: role.id,
      first_name: 'Integration',
      last_name: 'Audit',
      email: 'audit-' + require('crypto').randomBytes(8).toString('hex') + '@example.test',
      password_hash: 'integration-only-hash',
      status: 'ACTIVE',
      email_verified_at: new Date()
    });
    const audit = await FinancialAuditLog.create({
      admin_user_id: user.id,
      action: 'INTEGRATION_TEST',
      entity_type: 'TEST',
      entity_id: String(user.id),
      outcome: 'SUCCESS',
      metadata: { source: 'postgres-integration-test' }
    });
    const exported = await sequelize.query(
      'SELECT audit_log_id, event_payload, status FROM financial_audit_export_outbox WHERE audit_log_id = :id',
      { replacements: { id: audit.id }, type: QueryTypes.SELECT }
    );
    expect(exported).toHaveLength(1);
    expect(String(exported[0].audit_log_id)).toBe(String(audit.id));
    expect(exported[0].event_payload.action).toBe('INTEGRATION_TEST');
    expect(exported[0].status).toBe('PENDING');
    await sequelize.query(
      "UPDATE financial_audit_export_outbox SET status = 'FAILED', attempts = 12 WHERE audit_log_id = :id",
      { replacements: { id: audit.id } }
    );
    const exportService = require('../../services/financial-audit-export.service');
    await expect(exportService.retryFailedFinancialAuditExport({ auditLogId: String(audit.id) }))
      .resolves.toEqual({ audit_log_id: String(audit.id), status: 'PENDING' });

    await expect(sequelize.query(
      'UPDATE financial_audit_logs SET outcome = :outcome WHERE id = :id',
      { replacements: { outcome: 'FAILED', id: audit.id } }
    )).rejects.toThrow(/append-only/i);

    await expect(sequelize.query(
      'DELETE FROM financial_audit_logs WHERE id = :id',
      { replacements: { id: audit.id } }
    )).rejects.toThrow(/append-only/i);
  });
});
