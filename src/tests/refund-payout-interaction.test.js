'use strict';

jest.mock('../config/database', () => ({
  sequelize: { transaction: jest.fn() }
}));

jest.mock('../models', () => ({
  Refund: { create: jest.fn(), findOne: jest.fn(), findByPk: jest.fn(), findAll: jest.fn() },
  Order: { findByPk: jest.fn() },
  Payment: { findByPk: jest.fn(), findOne: jest.fn() },
  MerchantRelease: { findOne: jest.fn() },
  SupplierPayout: { findOne: jest.fn() },
  User: {},
  LedgerTransaction: {},
  RefundReconciliationEvent: {}
}));

jest.mock('../services/escrow-ledger.service', () => ({
  refundFromEscrow: jest.fn(),
  refundFromMerchantPayable: jest.fn()
}));

jest.mock('../services/supplier-payout.service', () => ({
  cancelUnsentSupplierPayoutsForRefund: jest.fn()
}));

jest.mock('../services/notification-outbox.service', () => ({
  enqueueNotification: jest.fn().mockResolvedValue(undefined)
}));
jest.mock('../services/financial-audit-outbox.service', () => ({
  enqueueFinancialAudit: jest.fn().mockResolvedValue(undefined)
}));

const { sequelize } = require('../config/database');
const { Refund, Order, Payment, MerchantRelease, SupplierPayout } = require('../models');
const { refundFromEscrow, refundFromMerchantPayable } = require('../services/escrow-ledger.service');
const { cancelUnsentSupplierPayoutsForRefund } = require('../services/supplier-payout.service');
const { enqueueNotification } = require('../services/notification-outbox.service');
const { enqueueFinancialAudit } = require('../services/financial-audit-outbox.service');
const { handleProviderRefundEvent } = require('../services/refund.service');

const transaction = { LOCK: { UPDATE: 'UPDATE' } };
const originalFetch = global.fetch;
const originalPaystackSecret = process.env.PAYSTACK_SECRET_KEY;

const setupTransaction = () => {
  sequelize.transaction.mockImplementation(async (...args) => {
    const callback = typeof args[0] === 'function' ? args[0] : args[1];
    return callback(transaction);
  });
};

const makeRefund = () => ({
  id: 51,
  order_id: 41,
  payment_id: 31,
  amount_minor: '25000',
  currency_code: 'NGN',
  status: 'PROCESSING',
  completed_at: null,
  update: jest.fn(async (values) => Object.assign(refund, values))
});

let refund;

afterEach(() => {
  global.fetch = originalFetch;
  if (originalPaystackSecret === undefined) delete process.env.PAYSTACK_SECRET_KEY;
  else process.env.PAYSTACK_SECRET_KEY = originalPaystackSecret;
});

beforeEach(() => {
  jest.clearAllMocks();
  setupTransaction();
  refund = makeRefund();
  Refund.create.mockResolvedValue(refund);
  Refund.findOne.mockResolvedValue(refund);
  Refund.findByPk.mockResolvedValue(refund);
  Refund.findAll.mockResolvedValue([]);
  MerchantRelease.findOne.mockResolvedValue({
    order_id: 41,
    status: 'RELEASED_TO_PAYABLE'
  });
  Order.findByPk.mockResolvedValue({
    id: 41,
    user_id: 17,
    order_number: 'OBC-41-TEST',
    update: jest.fn(async (values) => values)
  });
  Payment.findByPk.mockResolvedValue({ amount_minor: '100000' });
  Payment.findOne.mockResolvedValue({ id: 31, amount_minor: '100000', currency_code: 'NGN', provider_reference: 'PAY-REF-31' });
  SupplierPayout.findOne.mockResolvedValue(null);
});

describe('refund and supplier payout interaction', () => {
  test('cancels unsent approved supplier payout reservations before refund ledger debit', async () => {
    await handleProviderRefundEvent({
      refund_reference: 'OBC-RF-41-TEST',
      amount: 25000,
      currency: 'NGN',
      status: 'processed',
      id: 9001
    });

    expect(cancelUnsentSupplierPayoutsForRefund).toHaveBeenCalledWith(
      { orderId: 41 },
      { transaction }
    );
    expect(refundFromMerchantPayable).toHaveBeenCalledWith({
      refundId: 51,
      amountMinor: 25000,
      currencyCode: 'NGN'
    }, { transaction });
    expect(refundFromEscrow).not.toHaveBeenCalled();
    expect(refund.status).toBe('PROCESSED');
    expect(refund.completed_at).toBeTruthy();
    expect(enqueueNotification).toHaveBeenCalledWith(expect.objectContaining({
      transaction,
      userId: 17,
      type: 'REFUND_PROCESSED',
      dedupeKey: 'refund-processed:51'
    }));
  });

  test('locks the order before locking the refund during finalization', async () => {
    await handleProviderRefundEvent({
      refund_reference: 'OBC-RF-41-LOCK-ORDER-FIRST',
      amount: 25000,
      currency: 'NGN',
      status: 'processed',
      id: 9003
    });

    expect(Refund.findByPk).toHaveBeenCalledTimes(5);
    expect(Order.findByPk).toHaveBeenCalled();
    const lockedRefundCallOrder = Refund.findByPk.mock.invocationCallOrder[1];
    const orderLockCallOrder = Order.findByPk.mock.invocationCallOrder[0];
    expect(orderLockCallOrder).toBeLessThan(lockedRefundCallOrder);
    expect(Order.findByPk).toHaveBeenCalledWith(41, expect.objectContaining({
      transaction,
      lock: transaction.LOCK.UPDATE
    }));
  });


  test('ignores a delayed pending refund event after the refund is processed', async () => {
    refund.status = 'PROCESSED';
    refund.completed_at = new Date('2026-12-05T10:00:00.000Z');

    const result = await handleProviderRefundEvent({
      refund_reference: 'OBC-RF-41-TEST',
      amount: 25000,
      currency: 'NGN',
      status: 'pending',
      id: 9001
    });

    expect(result.stale).toBe(true);
    expect(refund.status).toBe('PROCESSED');
    expect(refund.update).not.toHaveBeenCalled();
    expect(refundFromMerchantPayable).not.toHaveBeenCalled();
    expect(refundFromEscrow).not.toHaveBeenCalled();
  });


  test('does not downgrade a refund while processed provider status awaits ledger finalization', async () => {
    refund.status = 'PROCESSING';
    refund.provider_status = 'processed';

    const result = await handleProviderRefundEvent({
      refund_reference: 'OBC-RF-41-TEST',
      amount: 25000,
      currency: 'NGN',
      status: 'pending',
      id: 9001
    });

    expect(result.stale).toBe(true);
    expect(refund.status).toBe('PROCESSING');
    expect(refund.provider_status).toBe('processed');
    expect(refund.update).not.toHaveBeenCalled();
    expect(refundFromMerchantPayable).not.toHaveBeenCalled();
    expect(refundFromEscrow).not.toHaveBeenCalled();
  });


  test('keeps a provider-confirmed refund in processing when the internal ledger reversal fails', async () => {
    const ledgerError = Object.assign(new Error('Insufficient merchant payable balance.'), { statusCode: 409 });
    refundFromMerchantPayable.mockRejectedValueOnce(ledgerError);

    await expect(handleProviderRefundEvent({
      refund_reference: 'OBC-RF-41-LEDGER-FAILURE',
      amount: 25000,
      currency: 'NGN',
      status: 'processed',
      id: 9010
    })).rejects.toMatchObject({ statusCode: 409 });

    expect(refund.status).toBe('PROCESSING');
    expect(refund.provider_status).toBe('processed');
    expect(refund.completed_at).toBeNull();
    expect(refundFromMerchantPayable).toHaveBeenCalledTimes(1);
  });


  test('reconciliation retries local ledger finalization for a provider-processed refund', async () => {
    refund.provider_reference = 'OBC-RF-41-RECOVER';
    refund.provider_status = 'processed';
    refund.status = 'PROCESSING';
    process.env.PAYSTACK_SECRET_KEY = 'test-secret';
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        status: true,
        data: [{
          reference: 'OBC-RF-41-RECOVER',
          amount: 25000,
          currency: 'NGN',
          status: 'processed',
          id: 9011
        }]
      })
    });

    const { reconcileRefund } = require('../services/refund.service');
    const result = await reconcileRefund({ refundId: 51 });

    expect(global.fetch).toHaveBeenCalledWith(
      expect.stringContaining('/refund?reference=OBC-RF-41-RECOVER'),
      expect.objectContaining({ method: 'GET' })
    );
    expect(refundFromMerchantPayable).toHaveBeenCalledWith({
      refundId: 51,
      amountMinor: 25000,
      currencyCode: 'NGN'
    }, { transaction });
    expect(refund.status).toBe('PROCESSED');
    expect(refund.completed_at).toBeTruthy();
    expect(result.refund.status).toBe('PROCESSED');
  });

  test('queues refund requested notification in the refund creation transaction', async () => {
    process.env.PAYSTACK_SECRET_KEY = 'test-secret';
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        status: true,
        data: { status: 'pending', id: 9004 }
      })
    });

    const { requestRefund } = require('../services/refund.service');
    await requestRefund({
      orderId: 41,
      amountMinor: 25000,
      reason: 'Customer requested a return',
      adminUserId: 4
    });

    expect(enqueueFinancialAudit).toHaveBeenCalledWith(expect.objectContaining({
      transaction,
      action: 'REFUND_REQUEST_CREATED'
    }));
    expect(enqueueNotification).toHaveBeenCalledWith(expect.objectContaining({
      transaction,
      userId: 17,
      type: 'REFUND_REQUESTED',
      dedupeKey: expect.stringMatching(/^refund-requested:/)
    }));
  });

  test('blocks new customer refund requests while supplier transfer is in progress or paid', async () => {
    SupplierPayout.findOne.mockResolvedValue({
      id: 77,
      status: 'TRANSFER_PENDING'
    });

    const { requestRefund } = require('../services/refund.service');
    await expect(requestRefund({
      orderId: 41,
      amountMinor: 25000,
      reason: 'Customer refund request',
      adminUserId: 4
    })).rejects.toMatchObject({ statusCode: 409 });

    expect(SupplierPayout.findOne).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        order_id: 41,
        status: expect.any(Object)
      }),
      transaction
    }));
  });

  test('notifies the customer when Paystack marks a refund failed', async () => {
    const { handleProviderRefundEvent } = require('../services/refund.service');
    await handleProviderRefundEvent({
      refund_reference: 'OBC-RF-41-FAILED',
      amount: 25000,
      currency: 'NGN',
      status: 'failed',
      id: 9012
    });

    expect(enqueueNotification).toHaveBeenCalledWith(expect.objectContaining({
      transaction,
      userId: 17,
      type: 'REFUND_FAILED',
      dedupeKey: 'refund-failed:51'
    }));
  });

  test('uses order escrow for a refund before merchant release', async () => {
    MerchantRelease.findOne.mockResolvedValue(null);

    await handleProviderRefundEvent({
      refund_reference: 'OBC-RF-41-TEST',
      amount: 25000,
      currency: 'NGN',
      status: 'processed',
      id: 9002
    });

    expect(refundFromEscrow).toHaveBeenCalledWith({
      refundId: 51,
      amountMinor: 25000,
      currencyCode: 'NGN'
    }, { transaction });
    expect(cancelUnsentSupplierPayoutsForRefund).not.toHaveBeenCalled();
    expect(refundFromMerchantPayable).not.toHaveBeenCalled();
  });
});
