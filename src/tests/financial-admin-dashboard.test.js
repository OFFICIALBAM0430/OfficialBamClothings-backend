'use strict';

jest.mock('../models', () => ({
  Payment: {},
  Refund: {},
  MerchantRelease: { findAll: jest.fn() },
  LedgerAccount: {},
  LedgerEntry: {},
  LedgerTransaction: {},
  SupplierPayout: { findAll: jest.fn() },
  RefundReconciliationEvent: { findAll: jest.fn() }
}));

const { MerchantRelease, SupplierPayout, RefundReconciliationEvent } = require('../models');
const service = require('../services/financial-reconciliation.service');

jest.spyOn(service, 'getSummary').mockResolvedValue({ successful_payments: { NGN: { count: 1, amount_minor: '10000' } } });
jest.spyOn(service, 'getOperationalExceptions').mockResolvedValue({ counts: { total: 1 }, exceptions: [] });

describe('admin financial dashboard aggregation', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    service.getSummary.mockResolvedValue({ successful_payments: { NGN: { count: 1, amount_minor: '10000' } } });
    service.getOperationalExceptions.mockResolvedValue({ counts: { total: 1 }, exceptions: [] });
    SupplierPayout.findAll.mockResolvedValue([{
      id: 5, payout_reference: 'OBC-SP-5', order_id: 10, supplier_id: 2,
      amount_minor: '7000', currency_code: 'NGN', status: 'TRANSFER_UNKNOWN',
      transfer_status: 'unknown', created_at: new Date('2026-12-05T10:00:00Z'),
      updated_at: new Date('2026-12-05T10:10:00Z')
    }]);
    MerchantRelease.findAll.mockResolvedValue([{
      id: 7, order_id: 10, amount_minor: '9000', currency_code: 'NGN',
      status: 'RELEASED_TO_PAYABLE', ledger_reference: 'ORDER-10-X',
      released_at: new Date('2026-12-05T09:00:00Z')
    }]);
    RefundReconciliationEvent.findAll.mockResolvedValue([{
      id: 9, refund_id: 4, admin_user_id: 1, action: 'RECONCILE',
      outcome: 'PENDING', provider_status: 'pending',
      created_at: new Date('2026-12-05T08:00:00Z')
    }]);
  });

  test('aggregates financial summary, exceptions, payout status, releases and refund history', async () => {
    const result = await service.getAdminDashboard();

    expect(result.financial_summary.successful_payments.NGN.amount_minor).toBe('10000');
    expect(result.operational_exceptions.counts.total).toBe(1);
    expect(result.supplier_payouts.status_counts_in_recent_20).toEqual({ TRANSFER_UNKNOWN: 1 });
    expect(result.supplier_payouts.recent[0]).toMatchObject({
      id: '5', order_id: '10', supplier_id: '2', amount_minor: '7000'
    });
    expect(result.merchant_releases.recent[0]).toMatchObject({
      id: '7', order_id: '10', amount_minor: '9000'
    });
    expect(result.refund_reconciliation_history[0]).toMatchObject({
      id: '9', refund_id: '4', admin_user_id: '1', action: 'RECONCILE'
    });
    expect(JSON.stringify(result)).not.toMatch(/account_number|recipient_code|transfer_code|otp|secret_key/i);
    expect(SupplierPayout.findAll).toHaveBeenCalledWith(expect.objectContaining({ limit: 20 }));
    expect(RefundReconciliationEvent.findAll).toHaveBeenCalledWith(expect.objectContaining({ limit: 20 }));
  });
});
