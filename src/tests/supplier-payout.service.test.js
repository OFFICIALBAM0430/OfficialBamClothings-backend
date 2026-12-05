'use strict';

jest.mock('../config/database', () => ({
  sequelize: { transaction: jest.fn() }
}));

jest.mock('../models', () => ({
  Order: { findByPk: jest.fn() },
  OrderItem: { findAll: jest.fn() },
  Payment: { findAll: jest.fn() },
  Refund: { findOne: jest.fn() },
  MerchantRelease: { findOne: jest.fn() },
  Supplier: { findByPk: jest.fn() },
  SupplierPayoutDestination: { findOne: jest.fn() },
  SupplierPayout: { findOne: jest.fn(), findByPk: jest.fn(), findAll: jest.fn(), create: jest.fn(), findAndCountAll: jest.fn() },
  FinancialAuditOutbox: { create: jest.fn() },
  User: {}
}));

jest.mock('../services/financial-audit-outbox.service', () => ({
  enqueueFinancialAudit: jest.fn().mockResolvedValue({})
}));

jest.mock('../services/escrow-ledger.service', () => ({
  reserveSupplierPayout: jest.fn(),
  releaseSupplierPayoutReservation: jest.fn()
}));

const { sequelize } = require('../config/database');
const models = require('../models');
const {
  reserveSupplierPayout,
  releaseSupplierPayoutReservation
} = require('../services/escrow-ledger.service');
const service = require('../services/supplier-payout.service');
const { enqueueFinancialAudit } = require('../services/financial-audit-outbox.service');

const tx = { LOCK: { UPDATE: 'UPDATE' } };
const eligibleOrder = {
  id: 41,
  fulfilment_status: 'DELIVERED',
  return_window_ends_at: new Date(Date.now() - 60_000),
  currency_code: 'NGN'
};

const setupTransaction = () => {
  sequelize.transaction.mockImplementation(async (...args) => {
    const callback = typeof args[0] === 'function' ? args[0] : args[1];
    return callback(tx);
  });
};

beforeEach(() => {
  jest.clearAllMocks();
  setupTransaction();
  models.Order.findByPk.mockResolvedValue(eligibleOrder);
  models.MerchantRelease.findOne.mockResolvedValue({
    status: 'RELEASED_TO_PAYABLE',
    amount_minor: '1000000'
  });
  models.Refund.findOne.mockResolvedValue(null);
  models.Payment.findAll.mockResolvedValue([
    { currency_code: 'NGN', status: 'SUCCESS' }
  ]);
  models.Supplier.findByPk.mockResolvedValue({ id: 9, status: 'ACTIVE' });
  models.SupplierPayoutDestination.findOne.mockResolvedValue({ id: 12, status: 'ACTIVE', currency_code: 'NGN' });
  models.SupplierPayout.findAll.mockResolvedValue([]);
  models.OrderItem.findAll.mockResolvedValue([
    { supplier_id: 9, supplier_cost_minor: '12000', supplier_currency_code: 'NGN', quantity: 2 },
    { supplier_id: 10, supplier_cost_minor: '8000', supplier_currency_code: 'NGN', quantity: 1 }
  ]);
});

describe('supplier payout approval workflow', () => {
  test('creates a pending request using checkout-time supplier cost snapshots', async () => {
    models.SupplierPayout.findOne.mockResolvedValue(null);
    models.SupplierPayout.create.mockImplementation(async (values) => ({ id: 77, ...values }));

    const payout = await service.createSupplierPayoutRequest({
      orderId: 41,
      supplierId: 9,
      adminUserId: 3
    });

    expect(payout.amount_minor).toBe(24000);
    expect(payout.status).toBe('PENDING_APPROVAL');
    expect(payout.requested_by).toBe(3);
    expect(models.SupplierPayout.create).toHaveBeenCalledTimes(1);
    expect(enqueueFinancialAudit).toHaveBeenCalledWith(expect.objectContaining({
      transaction: tx, adminUserId: 3, action: 'SUPPLIER_PAYOUT_REQUEST_CREATED', entityId: 77
    }));
  });

  test('blocks payout requests while the 48-hour return window is active', async () => {
    models.Order.findByPk.mockResolvedValue({
      ...eligibleOrder,
      return_window_ends_at: new Date(Date.now() + 60_000)
    });

    await expect(service.createSupplierPayoutRequest({
      orderId: 41,
      supplierId: 9,
      adminUserId: 3
    })).rejects.toMatchObject({ statusCode: 409 });

    expect(models.SupplierPayout.create).not.toHaveBeenCalled();
  });

  test('prevents the requesting administrator from approving their own request', async () => {
    models.SupplierPayout.findByPk.mockResolvedValue({
      id: 77,
      status: 'PENDING_APPROVAL',
      requested_by: 3
    });

    await expect(service.approveSupplierPayout({
      payoutId: 77,
      adminUserId: 3
    })).rejects.toMatchObject({ statusCode: 403 });

    expect(reserveSupplierPayout).not.toHaveBeenCalled();
  });

  test('reserves ledger funds when a different administrator approves', async () => {
    const payout = {
      id: 77,
      order_id: 41,
      supplier_id: 9,
      amount_minor: '24000',
      currency_code: 'NGN',
      status: 'PENDING_APPROVAL',
      requested_by: 3,
      update: jest.fn(async (values) => Object.assign(payout, values))
    };
    models.SupplierPayout.findByPk.mockResolvedValue(payout);

    const approved = await service.approveSupplierPayout({
      payoutId: 77,
      adminUserId: 4,
      approvalNote: 'Invoice and fulfilment checked'
    });

    expect(reserveSupplierPayout).toHaveBeenCalledWith({
      payoutId: '77',
      amountMinor: 24000,
      currencyCode: 'NGN'
    }, { transaction: tx });
    expect(approved.status).toBe('APPROVED_AWAITING_TRANSFER');
    expect(approved.approved_by).toBe(4);
    expect(enqueueFinancialAudit).toHaveBeenCalledWith(expect.objectContaining({
      transaction: tx, adminUserId: 4, action: 'SUPPLIER_PAYOUT_APPROVED', entityId: 77
    }));
    expect(models.Order.findByPk.mock.invocationCallOrder[0]).toBeLessThan(
      models.SupplierPayout.findByPk.mock.invocationCallOrder[1]
    );
  });

  test('blocks payout approval if supplier has no independently verified bank destination', async () => {
    const payout = {
      id: 83,
      order_id: 41,
      supplier_id: 9,
      amount_minor: '24000',
      currency_code: 'NGN',
      status: 'PENDING_APPROVAL',
      requested_by: 3,
      update: jest.fn()
    };
    models.SupplierPayout.findByPk.mockResolvedValue(payout);
    models.SupplierPayoutDestination.findOne.mockResolvedValue(null);

    await expect(service.approveSupplierPayout({
      payoutId: 83,
      adminUserId: 4
    })).rejects.toMatchObject({ statusCode: 409 });

    expect(reserveSupplierPayout).not.toHaveBeenCalled();
    expect(payout.update).not.toHaveBeenCalled();
  });

  test('does not mark payout approved when ledger reservation fails', async () => {
    const payout = {
      id: 78,
      order_id: 41,
      supplier_id: 9,
      amount_minor: '24000',
      currency_code: 'NGN',
      status: 'PENDING_APPROVAL',
      requested_by: 3,
      update: jest.fn()
    };
    models.SupplierPayout.findByPk.mockResolvedValue(payout);
    reserveSupplierPayout.mockRejectedValue(
      Object.assign(new Error('Insufficient payable balance'), { statusCode: 409 })
    );

    await expect(service.approveSupplierPayout({
      payoutId: 78,
      adminUserId: 4
    })).rejects.toMatchObject({ statusCode: 409 });

    expect(payout.update).not.toHaveBeenCalled();
  });

  test('records the rejecting administrator and reason', async () => {
    const payout = {
      id: 79,
      status: 'PENDING_APPROVAL',
      requested_by: 3,
      update: jest.fn(async (values) => Object.assign(payout, values))
    };
    models.SupplierPayout.findByPk.mockResolvedValue(payout);

    const rejected = await service.rejectSupplierPayout({
      payoutId: 79,
      adminUserId: 4,
      rejectionReason: 'Supplier invoice does not match'
    });

    expect(rejected.status).toBe('REJECTED');
    expect(rejected.rejected_by).toBe(4);
    expect(rejected.rejection_reason).toBe('Supplier invoice does not match');
    expect(enqueueFinancialAudit).toHaveBeenCalledWith(expect.objectContaining({
      transaction: tx, adminUserId: 4, action: 'SUPPLIER_PAYOUT_REJECTED', entityId: 79
    }));
  });

  test('blocks a payout when a previous partial or full refund was processed', async () => {
    const payout = {
      id: 81,
      order_id: 41,
      supplier_id: 9,
      amount_minor: '24000',
      currency_code: 'NGN',
      status: 'PENDING_APPROVAL',
      requested_by: 3,
      update: jest.fn()
    };
    models.SupplierPayout.findByPk.mockResolvedValue(payout);
    models.Refund.findOne.mockResolvedValue({ id: 502, status: 'PROCESSED' });

    await expect(service.approveSupplierPayout({
      payoutId: 81,
      adminUserId: 4
    })).rejects.toMatchObject({ statusCode: 409 });

    expect(reserveSupplierPayout).not.toHaveBeenCalled();
    expect(payout.update).not.toHaveBeenCalled();
  });

  test('does not approve a payout while an unresolved refund exists', async () => {
    const payout = {
      id: 80,
      order_id: 41,
      supplier_id: 9,
      amount_minor: '24000',
      currency_code: 'NGN',
      status: 'PENDING_APPROVAL',
      requested_by: 3,
      update: jest.fn()
    };
    models.SupplierPayout.findByPk.mockResolvedValue(payout);
    models.Refund.findOne.mockResolvedValue({ id: 501, status: 'PROCESSING' });

    await expect(service.approveSupplierPayout({
      payoutId: 80,
      adminUserId: 4
    })).rejects.toMatchObject({ statusCode: 409 });

    expect(reserveSupplierPayout).not.toHaveBeenCalled();
    expect(payout.update).not.toHaveBeenCalled();
  });

  test('cancels pending approval requests without releasing a ledger reservation', async () => {
    const payout = {
      id: 82,
      status: 'PENDING_APPROVAL',
      amount_minor: '18000',
      currency_code: 'NGN',
      update: jest.fn(async (values) => Object.assign(payout, values))
    };
    models.SupplierPayout.findAll.mockResolvedValue([payout]);

    await service.cancelUnsentSupplierPayoutsForRefund(
      { orderId: 41 },
      { transaction: tx }
    );

    expect(releaseSupplierPayoutReservation).not.toHaveBeenCalled();
    expect(payout.status).toBe('CANCELLED_REFUND');
  });

  test('cancels an approved but unsent payout and returns its reservation before refund finalization', async () => {
    const payout = {
      id: 77,
      amount_minor: '24000',
      currency_code: 'NGN',
      status: 'APPROVED_AWAITING_TRANSFER',
      update: jest.fn(async (values) => Object.assign(payout, values))
    };
    models.SupplierPayout.findAll.mockResolvedValue([payout]);

    const count = await service.cancelUnsentSupplierPayoutsForRefund(
      { orderId: 41 },
      { transaction: tx }
    );

    expect(releaseSupplierPayoutReservation).toHaveBeenCalledWith({
      payoutId: '77',
      amountMinor: 24000,
      currencyCode: 'NGN'
    }, { transaction: tx });
    expect(payout.update).toHaveBeenCalledWith(expect.objectContaining({
      status: 'CANCELLED_REFUND',
      cancellation_reason: expect.stringContaining('before supplier bank transfer.')
    }), { transaction: tx });
    expect(count).toBe(1);
  });

  test('requires the parent transaction when cancelling payout reservations for a refund', async () => {
    await expect(service.cancelUnsentSupplierPayoutsForRefund({ orderId: 41 }))
      .rejects.toMatchObject({ statusCode: 500 });
    expect(models.SupplierPayout.findAll).not.toHaveBeenCalled();
  });

  test('rejects unsafe or invalid supplier item quantities', async () => {
    models.SupplierPayout.findOne.mockResolvedValue(null);
    models.OrderItem.findAll.mockResolvedValue([
      { supplier_id: 9, supplier_cost_minor: '12000', supplier_currency_code: 'NGN', quantity: 0 }
    ]);

    await expect(service.createSupplierPayoutRequest({
      orderId: 41,
      supplierId: 9,
      adminUserId: 3
    })).rejects.toMatchObject({ statusCode: 409 });

    expect(models.SupplierPayout.create).not.toHaveBeenCalled();
  });
});
