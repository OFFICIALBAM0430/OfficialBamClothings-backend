'use strict';

jest.mock('../models', () => ({
  Payment: { findAll: jest.fn() },
  Refund: { findAll: jest.fn() },
  MerchantRelease: {},
  LedgerAccount: {},
  LedgerEntry: {},
  LedgerTransaction: {},
  SupplierPayout: { findAll: jest.fn() }
}));

const { Payment, Refund, SupplierPayout } = require('../models');
const { getOperationalExceptions } = require('../services/financial-reconciliation.service');

describe('financial operational exceptions', () => {
  const now = new Date('2026-12-05T12:00:00.000Z');

  beforeEach(() => {
    jest.clearAllMocks();
    Payment.findAll.mockResolvedValue([]);
    Refund.findAll.mockResolvedValue([
      {
        id: 1, order_id: 101, amount_minor: '25000', currency_code: 'NGN',
        status: 'PROCESSING', provider_status: 'processed',
        updated_at: new Date('2026-12-05T11:40:00.000Z')
      },
      {
        id: 2, order_id: 102, amount_minor: '5000', currency_code: 'NGN',
        status: 'NEEDS_ATTENTION', provider_status: 'needs-attention',
        updated_at: new Date('2026-12-05T11:50:00.000Z')
      }
    ]);
    SupplierPayout.findAll.mockResolvedValue([
      {
        id: 3, order_id: 103, supplier_id: 8, amount_minor: '90000', currency_code: 'NGN',
        status: 'TRANSFER_UNKNOWN', transfer_status: 'unknown',
        updated_at: new Date('2026-12-05T11:30:00.000Z')
      }
    ]);
  });

  test('returns bounded redacted refund and supplier payout exceptions with severity counts', async () => {
    const result = await getOperationalExceptions({ now });

    expect(Payment.findAll).toHaveBeenCalledWith(expect.objectContaining({ limit: 100 }));
    expect(Refund.findAll).toHaveBeenCalledWith(expect.objectContaining({
      limit: 100,
      attributes: ['id', 'order_id', 'amount_minor', 'currency_code', 'status', 'provider_status', 'updated_at']
    }));
    expect(SupplierPayout.findAll).toHaveBeenCalledWith(expect.objectContaining({
      limit: 100,
      attributes: ['id', 'order_id', 'supplier_id', 'amount_minor', 'currency_code', 'status', 'transfer_status', 'updated_at']
    }));
    expect(result.counts).toEqual({
      total: 3, payments: 0, refunds: 2, supplier_payouts: 1,
      critical: 1, high: 1, medium: 1
    });
    expect(result.exceptions[0]).toMatchObject({
      type: 'SUPPLIER_PAYOUT', id: '3', severity: 'CRITICAL'
    });
    expect(result.exceptions[1]).toMatchObject({
      type: 'REFUND', id: '1', severity: 'MEDIUM', age_minutes: 20
    });
    expect(result.exceptions[2]).toMatchObject({
      type: 'REFUND', id: '2', severity: 'HIGH'
    });
    expect(JSON.stringify(result)).not.toMatch(/account_number|recipient_code|otp|secret_key/i);
  });

  test('returns an empty queue when no unresolved exceptions exist', async () => {
    Payment.findAll.mockResolvedValue([]);
    Refund.findAll.mockResolvedValue([]);
    SupplierPayout.findAll.mockResolvedValue([]);

    const result = await getOperationalExceptions({ now });

    expect(result.counts.total).toBe(0);
    expect(result.exceptions).toEqual([]);
  });
});
