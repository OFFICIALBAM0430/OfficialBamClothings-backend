'use strict';

jest.mock('../config/database', () => ({ sequelize: { transaction: jest.fn(), fn: jest.fn((...args) => args), col: jest.fn((value) => value) } }));
jest.mock('../models', () => ({
  FinancialAuditOutbox: { create: jest.fn(), findAll: jest.fn(), findOne: jest.fn(), findByPk: jest.fn() },
  FinancialAuditLog: { create: jest.fn() }
}));
jest.mock('../services/financial-audit.service', () => ({
  safeMetadata: jest.fn((value) => ({ status: value.status }))
}));

const { sequelize } = require('../config/database');
const { FinancialAuditOutbox, FinancialAuditLog } = require('../models');
const { enqueueFinancialAudit, deliverFinancialAuditOutbox, getFinancialAuditOutboxHealth } = require('../services/financial-audit-outbox.service');

describe('financial audit outbox', () => {
  beforeEach(() => jest.clearAllMocks());

  test('requires the parent transaction before enqueueing', async () => {
    await expect(enqueueFinancialAudit({
      adminUserId: '2', action: 'REFUND_REQUESTED', entityType: 'REFUND', entityId: '4'
    })).rejects.toThrow('A live parent database transaction is required');
    expect(FinancialAuditOutbox.create).not.toHaveBeenCalled();
  });

  test('writes only allowlisted metadata inside the supplied transaction', async () => {
    const transaction = { finished: null };
    FinancialAuditOutbox.create.mockResolvedValue({ id: 'event-1' });
    await enqueueFinancialAudit({
      transaction, adminUserId: '2', action: 'REFUND_REQUESTED',
      entityType: 'REFUND', entityId: '4',
      metadata: { status: 'INITIATING', account_number: '1234567890' }
    });
    expect(FinancialAuditOutbox.create).toHaveBeenCalledWith(
      expect.objectContaining({
        admin_user_id: '2',
        entity_id: '4',
        metadata: { status: 'INITIATING' }
      }),
      { transaction }
    );
  });

  test('delivers an outbox row and immutable audit log in one transaction', async () => {
    const transaction = { LOCK: { UPDATE: 'UPDATE' } };
    const event = {
      id: 'event-2', status: 'PENDING', attempts: 0, next_attempt_at: new Date(0),
      admin_user_id: '2', action: 'PAYOUT_APPROVED', entity_type: 'PAYOUT',
      entity_id: '8', outcome: 'SUCCESS', metadata: {}, ip_address: null,
      user_agent: null, update: jest.fn().mockResolvedValue(undefined)
    };
    FinancialAuditOutbox.findAll.mockResolvedValue([{ id: 'event-2' }]);
    FinancialAuditOutbox.findByPk.mockResolvedValue(event);
    sequelize.transaction.mockImplementation(async (callback) => callback(transaction));
    FinancialAuditLog.create.mockResolvedValue({ id: 'log-1' });

    const result = await deliverFinancialAuditOutbox({ now: new Date() });

    expect(FinancialAuditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({ outbox_event_id: 'event-2', action: 'PAYOUT_APPROVED' }),
      { transaction }
    );
    expect(event.update).toHaveBeenCalledWith(expect.objectContaining({ status: 'DELIVERED' }), { transaction });
    expect(result.delivered).toBe(1);
  });
});