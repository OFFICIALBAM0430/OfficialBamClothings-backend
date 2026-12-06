'use strict';

jest.mock('../models', () => ({
  Payment: { findAll: jest.fn() },
  Refund: { findAll: jest.fn() },
  SupplierPayout: { findAll: jest.fn() }
}));

const { Payment, Refund, SupplierPayout } = require('../models');
const { getOperationalExceptions } = require('../services/financial-reconciliation.service');

describe('financial operational exception monitoring', () => {
  beforeEach(() => jest.clearAllMocks());

  test('counts uncertain payments, refunds and transfers without returning secrets', async () => {
    Payment.findAll.mockResolvedValue([
      { id: 1, order_id: 11, status: 'INITIATION_UNKNOWN', updated_at: new Date('2026-12-01T00:00:00Z') },
      { id: 2, order_id: 12, status: 'AMOUNT_MISMATCH', updated_at: new Date('2026-12-01T01:00:00Z') }
    ]);
    Refund.findAll.mockResolvedValue([
      { id: 3, order_id: 13, amount_minor: '5000', currency_code: 'NGN', status: 'NEEDS_ATTENTION', provider_status: 'needs-attention', updated_at: new Date('2026-12-01T02:00:00Z') }
    ]);
    SupplierPayout.findAll.mockResolvedValue([
      { id: 4, order_id: 14, supplier_id: 5, amount_minor: '7000', currency_code: 'NGN', status: 'TRANSFER_UNKNOWN', transfer_status: 'unknown', updated_at: new Date('2026-12-01T03:00:00Z') }
    ]);
    const result = await getOperationalExceptions({ now: new Date('2026-12-01T04:00:00Z') });
    expect(result.counts).toEqual({ total: 4, payments: 2, refunds: 1, supplier_payouts: 1, critical: 2, high: 2, medium: 0 });
    expect(result.exceptions.map((item) => item.type)).toEqual(['PAYMENT', 'PAYMENT', 'REFUND', 'SUPPLIER_PAYOUT']);
    expect(JSON.stringify(result)).not.toContain('bank_account');
    expect(Payment.findAll).toHaveBeenCalledTimes(1);
    expect(Refund.findAll).toHaveBeenCalledTimes(1);
    expect(SupplierPayout.findAll).toHaveBeenCalledTimes(1);
  });
});
