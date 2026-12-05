'use strict';

jest.mock('../models', () => ({
  FinancialAuditLog: {
    create: jest.fn(),
    findAndCountAll: jest.fn()
  }
}));

const { FinancialAuditLog } = require('../models');
const { recordFinancialAudit, listFinancialAuditLogs, safeMetadata } = require('../services/financial-audit.service');

describe('financial audit service', () => {
  beforeEach(() => jest.clearAllMocks());

  test('only persists allowlisted metadata and never records sensitive values', async () => {
    FinancialAuditLog.create.mockResolvedValue({});
    const req = { user: { id: 12 }, ip: '127.0.0.1', get: () => 'test-agent' };
    await recordFinancialAudit({
      req, action: 'SUPPLIER_TRANSFER_INITIATED', entityType: 'SUPPLIER_PAYOUT', entityId: 44,
      metadata: {
        status: 'TRANSFER_PENDING', amount_minor: '12000', currency_code: 'NGN',
        account_number: '0123456789', recipient_code: 'RCP_secret', otp: '123456',
        transfer_code: 'TRF_secret', api_key: 'secret'
      }
    });
    const saved = FinancialAuditLog.create.mock.calls[0][0];
    expect(saved.metadata).toEqual({ status: 'TRANSFER_PENDING', amount_minor: '12000', currency_code: 'NGN' });
    expect(JSON.stringify(saved)).not.toMatch(/0123456789|RCP_secret|123456|TRF_secret|secret/);
    expect(saved.admin_user_id).toBe(12);
    expect(saved.entity_id).toBe('44');
  });

  test('does not throw when the secondary audit write fails', async () => {
    const error = jest.spyOn(console, 'error').mockImplementation(() => {});
    FinancialAuditLog.create.mockRejectedValue(new Error('database unavailable'));
    await expect(recordFinancialAudit({
      req: { user: { id: 1 }, ip: '127.0.0.1', get: () => '' },
      action: 'REFUND_RECONCILED', entityType: 'REFUND', entityId: 9
    })).resolves.toBeUndefined();
    expect(error).toHaveBeenCalled();
    error.mockRestore();
  });

  test('paginates and returns audit events without exposing mutable model instances', async () => {
    FinancialAuditLog.findAndCountAll.mockResolvedValue({
      count: 1,
      rows: [{
        id: 3, admin_user_id: 12, action: 'REFUND_RECONCILED', entity_type: 'REFUND',
        entity_id: '9', outcome: 'SUCCESS', metadata: { status: 'PROCESSED' },
        ip_address: '127.0.0.1', user_agent: 'test-agent', created_at: new Date('2026-12-05T10:00:00Z')
      }]
    });
    const result = await listFinancialAuditLogs({ page: 2, limit: 10, action: 'REFUND_RECONCILED' });
    expect(FinancialAuditLog.findAndCountAll).toHaveBeenCalledWith(expect.objectContaining({
      limit: 10, offset: 10, where: { action: 'REFUND_RECONCILED' }
    }));
    expect(result).toMatchObject({
      page: 2, limit: 10, total: 1, total_pages: 1,
      events: [{ id: '3', admin_user_id: '12', entity_id: '9', action: 'REFUND_RECONCILED' }]
    });
  });

  test('metadata allowlist rejects arbitrary free-form keys', () => {
    expect(safeMetadata({ reason: 'full bank details', reason_code: 'ADMIN_REJECTION', password: 'x' }))
      .toEqual({ reason_code: 'ADMIN_REJECTION' });
  });
});
