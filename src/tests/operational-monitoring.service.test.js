'use strict';

jest.mock('../config/database', () => ({ sequelize: { authenticate: jest.fn().mockResolvedValue(true) } }));
jest.mock('../services/financial-reconciliation.service', () => ({ getOperationalExceptions: jest.fn() }));
jest.mock('../services/financial-audit-export.service', () => ({ getFinancialAuditExportHealth: jest.fn() }));
jest.mock('../services/operational-alert.service', () => ({ sendOperationalAlert: jest.fn().mockResolvedValue({ sent: true }) }));
jest.mock('../services/webhook-inbox.service', () => ({ getWebhookInboxHealth: jest.fn() }));
jest.mock('../services/financial-audit-outbox.service', () => ({ getFinancialAuditOutboxHealth: jest.fn() }));
jest.mock('../services/notification-outbox.service', () => ({ getNotificationOutboxHealth: jest.fn() }));
jest.mock('../services/email-notification-outbox.service', () => ({ getEmailNotificationOutboxHealth: jest.fn() }));

const { sendOperationalAlert } = require('../services/operational-alert.service');
const { sequelize } = require('../config/database');
const { getOperationalExceptions } = require('../services/financial-reconciliation.service');
const { getFinancialAuditExportHealth } = require('../services/financial-audit-export.service');
const { getWebhookInboxHealth } = require('../services/webhook-inbox.service');
const { getFinancialAuditOutboxHealth } = require('../services/financial-audit-outbox.service');
const { getNotificationOutboxHealth } = require('../services/notification-outbox.service');
const { getEmailNotificationOutboxHealth } = require('../services/email-notification-outbox.service');
const { runOperationalMonitoring, sumWebhookCounts } = require('../services/operational-monitoring.service');

describe('operational queue monitoring', () => {
  const originalEnv = process.env;
  beforeEach(() => {
    jest.clearAllMocks();
    sequelize.authenticate.mockResolvedValue(true);
    getOperationalExceptions.mockResolvedValue({ counts: { payments: 0, refunds: 0, supplier_payouts: 0 } });
    getFinancialAuditExportHealth.mockResolvedValue({ counts: { PENDING: 0, PROCESSING: 0, FAILED: 0 }, oldest_pending_age_seconds: null });
    process.env = {
      ...originalEnv,
      OPERATIONAL_ALERTS_ENABLED: 'true',
      WEBHOOK_INBOX_ENABLED: 'true',
      FINANCIAL_AUDIT_OUTBOX_ENABLED: 'true',
      NOTIFICATION_OUTBOX_ENABLED: 'true',
      EMAIL_NOTIFICATION_OUTBOX_ENABLED: 'true',
      FINANCIAL_AUDIT_EXPORT_ENABLED: 'true'
    };
  });
  afterAll(() => { process.env = originalEnv; });

  test('sums webhook provider states safely', () => {
    expect(sumWebhookCounts({
      PAYSTACK: { PENDING: 2, FAILED: 1 },
      AFTERSHIP: { PENDING: 3, FAILED: 4 }
    }, 'FAILED')).toBe(5);
  });

  test('alerts on failed items and queues pending for more than five minutes', async () => {
    getWebhookInboxHealth.mockResolvedValue({
      counts: { PAYSTACK: { PENDING: 2, PROCESSING: 0, FAILED: 1 } },
      oldest_pending: { age_seconds: 360 }
    });
    getFinancialAuditOutboxHealth.mockResolvedValue({
      counts: { PENDING: 1, FAILED: 0 }, oldest_pending_age_seconds: 360
    });
    getNotificationOutboxHealth.mockResolvedValue({
      counts: { PENDING: 0, FAILED: 2 }, oldest_pending_age_seconds: null
    });
    getEmailNotificationOutboxHealth.mockResolvedValue({
      counts: { PENDING: 0, FAILED: 0 }, oldest_pending_age_seconds: null,
      stale_processing_count: 1, oldest_stale_processing_age_seconds: 360
    });

    const result = await runOperationalMonitoring();
    expect(result).toEqual({ checks: 7, failures: 0, database_available: true });
    expect(sendOperationalAlert).toHaveBeenCalledWith(expect.objectContaining({ event: 'WEBHOOK_INBOX_EVENTS_FAILED' }));
    expect(sendOperationalAlert).toHaveBeenCalledWith(expect.objectContaining({ event: 'WEBHOOK_INBOX_QUEUE_BACKLOG' }));
    expect(sendOperationalAlert).toHaveBeenCalledWith(expect.objectContaining({ event: 'FINANCIAL_AUDIT_OUTBOX_QUEUE_BACKLOG' }));
    expect(sendOperationalAlert).toHaveBeenCalledWith(expect.objectContaining({ event: 'NOTIFICATION_OUTBOX_EVENTS_FAILED' }));
    expect(sendOperationalAlert).toHaveBeenCalledWith(expect.objectContaining({ event: 'EMAIL_NOTIFICATION_OUTBOX_QUEUE_BACKLOG' }));
  });

  test('alerts on unresolved payment, refund and supplier transfer outcomes', async () => {
    getOperationalExceptions.mockResolvedValue({ counts: { payments: 2, refunds: 1, supplier_payouts: 1 } });
    process.env.WEBHOOK_INBOX_ENABLED = 'false';
    process.env.FINANCIAL_AUDIT_OUTBOX_ENABLED = 'false';
    process.env.NOTIFICATION_OUTBOX_ENABLED = 'false';
    process.env.EMAIL_NOTIFICATION_OUTBOX_ENABLED = 'false';
    process.env.FINANCIAL_AUDIT_EXPORT_ENABLED = 'false';
    const result = await runOperationalMonitoring();
    expect(result).toEqual({ checks: 2, failures: 0, database_available: true });
    expect(sendOperationalAlert).toHaveBeenCalledWith(expect.objectContaining({ event: 'PAYMENT_RECONCILIATION_REQUIRED' }));
    expect(sendOperationalAlert).toHaveBeenCalledWith(expect.objectContaining({ event: 'REFUND_RECONCILIATION_REQUIRED' }));
    expect(sendOperationalAlert).toHaveBeenCalledWith(expect.objectContaining({ event: 'SUPPLIER_TRANSFER_RECONCILIATION_REQUIRED' }));
  });

  test('does not query queues whose workers are disabled', async () => {
    process.env.WEBHOOK_INBOX_ENABLED = 'false';
    process.env.FINANCIAL_AUDIT_OUTBOX_ENABLED = 'false';
    process.env.NOTIFICATION_OUTBOX_ENABLED = 'false';
    process.env.EMAIL_NOTIFICATION_OUTBOX_ENABLED = 'false';
    process.env.FINANCIAL_AUDIT_EXPORT_ENABLED = 'false';
    const result = await runOperationalMonitoring();
    expect(result).toEqual({ checks: 2, failures: 0, database_available: true });
    expect(getWebhookInboxHealth).not.toHaveBeenCalled();
    expect(getFinancialAuditOutboxHealth).not.toHaveBeenCalled();
  });

  test('alerts through the database-independent path when PostgreSQL is down', async () => {
    sequelize.authenticate.mockRejectedValue(new Error('private database URL'));
    const result = await runOperationalMonitoring();
    expect(result).toEqual({ checks: 1, failures: 1, database_available: false });
    expect(sendOperationalAlert).toHaveBeenCalledWith(expect.objectContaining({ event: 'DATABASE_UNAVAILABLE' }));
    expect(getWebhookInboxHealth).not.toHaveBeenCalled();
    expect(getOperationalExceptions).not.toHaveBeenCalled();
  });

  test('reports monitoring query failures without leaking the error message', async () => {
    getWebhookInboxHealth.mockRejectedValue(new Error('sensitive database connection string'));
    process.env.FINANCIAL_AUDIT_OUTBOX_ENABLED = 'false';
    process.env.NOTIFICATION_OUTBOX_ENABLED = 'false';
    process.env.EMAIL_NOTIFICATION_OUTBOX_ENABLED = 'false';
    process.env.FINANCIAL_AUDIT_EXPORT_ENABLED = 'false';
    const result = await runOperationalMonitoring();
    expect(result).toEqual({ checks: 3, failures: 1, database_available: true });
    expect(sendOperationalAlert).toHaveBeenCalledWith(expect.objectContaining({
      event: 'OPERATIONAL_MONITORING_CHECK_FAILED',
      errorCode: 'Error'
    }));
    expect(JSON.stringify(sendOperationalAlert.mock.calls)).not.toContain('sensitive database');
  });
});
