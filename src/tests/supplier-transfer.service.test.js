'use strict';

jest.mock('../config/database', () => ({
  sequelize: { transaction: jest.fn() }
}));

jest.mock('../models', () => ({
  SupplierPayout: { findByPk: jest.fn(), findOne: jest.fn(), update: jest.fn() },
  SupplierPayoutDestination: { findOne: jest.fn() },
  Supplier: { findByPk: jest.fn() },
  Order: { findByPk: jest.fn() },
  MerchantRelease: { findOne: jest.fn() },
  Refund: { findOne: jest.fn() }
}));

jest.mock('../services/financial-audit-outbox.service', () => ({ enqueueFinancialAudit: jest.fn().mockResolvedValue({ id: 'audit-event' }) }));

jest.mock('../services/paystack-transfer.service', () => ({
  initiateTransfer: jest.fn(),
  finalizeTransfer: jest.fn(),
  verifyTransfer: jest.fn()
}));

jest.mock('../services/escrow-ledger.service', () => ({
  settleSupplierPayout: jest.fn(),
  releaseSupplierPayoutReservation: jest.fn(),
  reverseSupplierPayoutSettlement: jest.fn()
}));

const { sequelize } = require('../config/database');
const models = require('../models');
const paystack = require('../services/paystack-transfer.service');
const { enqueueFinancialAudit } = require('../services/financial-audit-outbox.service');
const ledger = require('../services/escrow-ledger.service');
const service = require('../services/supplier-transfer.service');

const transaction = { LOCK: { UPDATE: 'UPDATE' } };
const payout = {
  id: 71,
  order_id: 41,
  supplier_id: 9,
  amount_minor: '25000',
  currency_code: 'NGN',
  approved_by: 3,
  status: 'APPROVED_AWAITING_TRANSFER',
  payout_reference: 'OBC-SP-71-9-ABC',
  update: jest.fn(async (values) => Object.assign(payout, values))
};

beforeEach(() => {
  process.env.PAYSTACK_SUPPLIER_TRANSFERS_ENABLED = 'true';
  jest.clearAllMocks();
  Object.assign(payout, {
    id: 71,
    order_id: 41,
    supplier_id: 9,
    amount_minor: '25000',
    currency_code: 'NGN',
    approved_by: 3,
    status: 'APPROVED_AWAITING_TRANSFER',
    transfer_reference: null,
    transfer_code: null,
    transfer_initiated_by: null
  });
  sequelize.transaction.mockImplementation(async (...args) => {
    const callback = typeof args[0] === 'function' ? args[0] : args[1];
    return callback(transaction);
  });
  models.SupplierPayout.findByPk.mockResolvedValue(payout);
  models.SupplierPayout.findOne.mockResolvedValue(payout);
  models.SupplierPayout.update.mockResolvedValue([1]);
  models.SupplierPayoutDestination.findOne.mockResolvedValue({
    id: 12,
    supplier_id: 9,
    recipient_code: 'RCP_example123',
    currency_code: 'NGN',
    status: 'ACTIVE'
  });
  models.Supplier.findByPk.mockResolvedValue({ id: 9, name: 'Example Supplier', status: 'ACTIVE' });
  models.Order.findByPk.mockResolvedValue({
    id: 41,
    order_number: 'OBC-41',
    fulfilment_status: 'DELIVERED',
    return_window_ends_at: new Date(Date.now() - 60_000)
  });
  models.MerchantRelease.findOne.mockResolvedValue({ status: 'RELEASED_TO_PAYABLE' });
  models.Refund.findOne.mockResolvedValue(null);
  paystack.initiateTransfer.mockImplementation(async ({ reference }) => ({
    reference,
    amount: 25000,
    currency: 'NGN',
    status: 'pending',
    transfer_code: 'TRF_12345',
    id: 900
  }));
});

describe('supplier Paystack transfer workflow', () => {
  test('keeps supplier transfers disabled unless the feature flag is explicitly enabled', async () => {
    delete process.env.PAYSTACK_SUPPLIER_TRANSFERS_ENABLED;

    await expect(service.initiateSupplierPayoutTransfer({
      payoutId: 71,
      adminUserId: 4
    })).rejects.toMatchObject({ statusCode: 503 });

    expect(paystack.initiateTransfer).not.toHaveBeenCalled();
  });

  test('requires a different administrator from the payout approver to initiate transfer', async () => {
    await expect(service.initiateSupplierPayoutTransfer({
      payoutId: 71,
      adminUserId: 3
    })).rejects.toMatchObject({ statusCode: 403 });

    expect(paystack.initiateTransfer).not.toHaveBeenCalled();
  });

  test('creates one transfer reference and records pending provider status', async () => {
    const result = await service.initiateSupplierPayoutTransfer({
      payoutId: 71,
      adminUserId: 4
    });

    expect(paystack.initiateTransfer).toHaveBeenCalledTimes(1);
    expect(enqueueFinancialAudit).toHaveBeenCalledWith(expect.objectContaining({ transaction, adminUserId: 4, action: 'SUPPLIER_TRANSFER_INITIATED' }));
    const request = paystack.initiateTransfer.mock.calls[0][0];
    expect(request).toMatchObject({
      amountMinor: 25000,
      recipientCode: 'RCP_example123',
      currency: 'NGN'
    });
    expect(request.reference).toMatch(/^obcsp-71-[a-f0-9]{20}$/);
    expect(models.SupplierPayout.update).toHaveBeenCalledWith(expect.objectContaining({
      status: 'TRANSFER_PENDING',
      transfer_status: 'pending',
      transfer_code: 'TRF_12345'
    }), { where: { id: 71, status: 'TRANSFER_INITIATING' } });
    expect(result).toBe(payout);
  });

  test('keeps the payout reserved and marks an ambiguous provider response unknown', async () => {
    paystack.initiateTransfer.mockRejectedValue(new Error('Network timeout'));

    await expect(service.initiateSupplierPayoutTransfer({
      payoutId: 71,
      adminUserId: 4
    })).rejects.toMatchObject({ statusCode: 503 });

    expect(models.SupplierPayout.update).toHaveBeenCalledWith(expect.objectContaining({
      status: 'TRANSFER_UNKNOWN',
      transfer_status: 'unknown'
    }), { where: { id: 71, status: 'TRANSFER_INITIATING' } });
  });

  test('claims OTP finalization so a second administrator cannot submit it concurrently', async () => {
    payout.status = 'TRANSFER_OTP_REQUIRED';
    payout.transfer_code = 'TRF_OTP_123';
    payout.transfer_reference = 'obcsp-71-0123456789abcdef0123';
    payout.transfer_initiated_by = 4;

    let resolveProvider;
    paystack.finalizeTransfer.mockReturnValue(new Promise((resolve) => {
      resolveProvider = resolve;
    }));

    const firstAttempt = service.finalizeSupplierPayoutTransfer({
      payoutId: 71,
      adminUserId: 5,
      otp: '123456'
    });

    // Allow the transaction to lock and claim the payout before the provider call resolves.
    await new Promise((resolve) => setImmediate(resolve));
    expect(payout.status).toBe('TRANSFER_FINALIZING');
    expect(paystack.finalizeTransfer).toHaveBeenCalledTimes(1);

    await expect(service.finalizeSupplierPayoutTransfer({
      payoutId: 71,
      adminUserId: 6,
      otp: '123456'
    })).rejects.toMatchObject({ statusCode: 409 });

    resolveProvider({
      reference: payout.transfer_reference,
      amount: 25000,
      currency: 'NGN',
      status: 'pending',
      transfer_code: 'TRF_OTP_123'
    });
    await firstAttempt;

    expect(paystack.finalizeTransfer).toHaveBeenCalledTimes(1);
    expect(models.SupplierPayout.update).toHaveBeenCalledWith(expect.objectContaining({
      status: 'TRANSFER_PENDING',
      transfer_status: 'pending'
    }), { where: { id: 71, status: 'TRANSFER_FINALIZING' } });
  });

  test('locks the order before the payout when processing provider transfer events', async () => {
    payout.status = 'TRANSFER_PENDING';
    payout.transfer_reference = 'obcsp-71-0123456789abcdef0123';

    await service.handleProviderTransferEvent({
      reference: payout.transfer_reference,
      amount: 25000,
      currency: 'NGN',
      status: 'pending'
    });

    const orderLockCall = models.Order.findByPk.mock.invocationCallOrder[0];
    const payoutLockCall = models.SupplierPayout.findByPk.mock.invocationCallOrder[0];
    expect(orderLockCall).toBeLessThan(payoutLockCall);
    expect(models.Order.findByPk).toHaveBeenCalledWith(41, expect.objectContaining({
      transaction,
      lock: transaction.LOCK.UPDATE
    }));
    expect(models.SupplierPayout.findByPk).toHaveBeenCalledWith(71, expect.objectContaining({
      transaction,
      lock: transaction.LOCK.UPDATE
    }));
  });

  test('posts the settlement journal only after a matching success event', async () => {
    payout.status = 'TRANSFER_PENDING';
    payout.transfer_reference = 'obcsp-71-0123456789abcdef0123';
    payout.transfer_initiated_by = 4;
    await service.handleProviderTransferEvent({
      reference: payout.transfer_reference,
      amount: 25000,
      currency: 'NGN',
      status: 'success',
      transfer_code: 'TRF_12345',
      id: 900,
      recipient: { recipient_code: 'RCP_example123' }
    });

    expect(ledger.settleSupplierPayout).toHaveBeenCalledWith({
      payoutId: '71',
      amountMinor: 25000,
      currencyCode: 'NGN'
    }, { transaction });
    expect(payout.status).toBe('PAID');
    expect(enqueueFinancialAudit).toHaveBeenCalledWith(expect.objectContaining({ transaction, adminUserId: 4, action: 'SUPPLIER_TRANSFER_PAID' }));
  });

  test('does not post the settlement journal twice for a duplicate success event', async () => {
    payout.status = 'PAID';
    payout.transfer_reference = 'obcsp-71-0123456789abcdef0123';

    const result = await service.handleProviderTransferEvent({
      reference: payout.transfer_reference,
      amount: 25000,
      currency: 'NGN',
      status: 'success'
    });

    expect(result.duplicate).toBe(true);
    expect(ledger.settleSupplierPayout).not.toHaveBeenCalled();
  });

  test('ignores a delayed pending event after the payout is already paid', async () => {
    payout.status = 'PAID';
    payout.transfer_reference = 'obcsp-71-0123456789abcdef0123';

    const result = await service.handleProviderTransferEvent({
      reference: payout.transfer_reference,
      amount: 25000,
      currency: 'NGN',
      status: 'pending'
    });

    expect(result.stale).toBe(true);
    expect(payout.status).toBe('PAID');
    expect(ledger.settleSupplierPayout).not.toHaveBeenCalled();
    expect(ledger.releaseSupplierPayoutReservation).not.toHaveBeenCalled();
  });

  test('releases the reservation when Paystack confirms transfer failure', async () => {
    payout.status = 'TRANSFER_PENDING';
    payout.transfer_reference = 'obcsp-71-0123456789abcdef0123';

    await service.handleProviderTransferEvent({
      reference: payout.transfer_reference,
      amount: 25000,
      currency: 'NGN',
      status: 'failed',
      reason: 'Beneficiary bank rejected the transfer'
    });

    expect(ledger.releaseSupplierPayoutReservation).toHaveBeenCalledWith({
      payoutId: '71',
      amountMinor: 25000,
      currencyCode: 'NGN'
    }, { transaction });
    expect(payout.status).toBe('TRANSFER_FAILED');
  });

  test('reverses a previously settled payout and releases its reservation after provider reversal', async () => {
    payout.status = 'PAID';
    payout.transfer_reference = 'obcsp-71-0123456789abcdef0123';

    await service.handleProviderTransferEvent({
      reference: payout.transfer_reference,
      amount: 25000,
      currency: 'NGN',
      status: 'reversed',
      reason: 'Beneficiary bank returned funds'
    });

    expect(ledger.reverseSupplierPayoutSettlement).toHaveBeenCalledWith({
      payoutId: '71',
      amountMinor: 25000,
      currencyCode: 'NGN'
    }, { transaction });
    expect(ledger.releaseSupplierPayoutReservation).toHaveBeenCalledWith({
      payoutId: '71',
      amountMinor: 25000,
      currencyCode: 'NGN'
    }, { transaction });
    expect(payout.status).toBe('TRANSFER_REVERSED');
  });

  test('rejects a webhook with mismatched amount or currency', async () => {
    payout.status = 'TRANSFER_PENDING';
    payout.transfer_reference = 'obcsp-71-0123456789abcdef0123';

    await expect(service.handleProviderTransferEvent({
      reference: payout.transfer_reference,
      amount: 25001,
      currency: 'NGN',
      status: 'success'
    })).rejects.toMatchObject({ statusCode: 409 });

    expect(ledger.settleSupplierPayout).not.toHaveBeenCalled();
  });
});
