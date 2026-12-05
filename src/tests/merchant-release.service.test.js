'use strict';

jest.mock('../config/database', () => ({
  sequelize: { transaction: jest.fn() }
}));

jest.mock('sequelize', () => ({
  Op: { in: Symbol.for('in'), lte: Symbol.for('lte') },
  Transaction: { ISOLATION_LEVELS: { SERIALIZABLE: 'SERIALIZABLE' } }
}));

jest.mock('../models', () => ({
  Order: { findByPk: jest.fn(), findAll: jest.fn() },
  Payment: { findAll: jest.fn() },
  Refund: { findOne: jest.fn(), findAll: jest.fn() },
  MerchantRelease: { findOne: jest.fn(), create: jest.fn() }
}));

jest.mock('../services/financial-audit-outbox.service', () => ({
  enqueueFinancialAudit: jest.fn().mockResolvedValue({})
}));

jest.mock('../services/escrow-ledger.service', () => ({
  releaseEscrowToMerchant: jest.fn()
}));

const { sequelize } = require('../config/database');
const { Order, Payment, Refund, MerchantRelease } = require('../models');
const { releaseEscrowToMerchant } = require('../services/escrow-ledger.service');
const { releaseOneEligibleOrder, markOrderDelivered } = require('../services/merchant-release.service');
const { enqueueFinancialAudit } = require('../services/financial-audit-outbox.service');

const transaction = { LOCK: { UPDATE: 'UPDATE' } };
const now = new Date('2026-12-05T12:00:00.000Z');

const makeOrder = () => ({
  id: 41,
  fulfilment_status: 'DELIVERED',
  payment_status: 'PAID',
  order_status: 'DELIVERED',
  return_window_ends_at: new Date('2026-12-03T12:00:00.000Z'),
  currency_code: 'NGN',
  total_minor: '100000'
});

beforeEach(() => {
  jest.clearAllMocks();
  sequelize.transaction.mockImplementation(async (...args) => {
    const callback = typeof args[0] === 'function' ? args[0] : args[1];
    return callback(transaction);
  });
  Order.findByPk.mockResolvedValue(makeOrder());
  MerchantRelease.findOne.mockResolvedValue(null);
  Refund.findOne.mockResolvedValue(null);
  Payment.findAll.mockResolvedValue([
    { amount_minor: '100000', currency_code: 'NGN' }
  ]);
  Refund.findAll.mockResolvedValue([]);
  MerchantRelease.create.mockImplementation(async (values) => values);
});

describe('merchant release and refund concurrency protection', () => {
  test('locks the order before checking refund state', async () => {
    await releaseOneEligibleOrder(41, now);

    const orderLockCall = Order.findByPk.mock.invocationCallOrder[0];
    const refundCheckCall = Refund.findOne.mock.invocationCallOrder[0];
    expect(orderLockCall).toBeLessThan(refundCheckCall);
    expect(Order.findByPk).toHaveBeenCalledWith(41, expect.objectContaining({
      transaction,
      lock: transaction.LOCK.UPDATE
    }));
  });

  test('does not release an order marked refund-pending even if no active refund row is found', async () => {
    Order.findByPk.mockResolvedValue({
      ...makeOrder(),
      payment_status: 'REFUND_PENDING'
    });

    const result = await releaseOneEligibleOrder(41, now);

    expect(result).toEqual({ released: false, reason: 'PAYMENT_NOT_RELEASABLE' });
    expect(MerchantRelease.findOne).not.toHaveBeenCalled();
    expect(releaseEscrowToMerchant).not.toHaveBeenCalled();
  });

  test('does not release escrow while a refund is active', async () => {
    Refund.findOne.mockResolvedValue({ id: 51, status: 'PROCESSING' });

    const result = await releaseOneEligibleOrder(41, now);

    expect(result).toEqual({ released: false, reason: 'REFUND_PENDING' });
    expect(Payment.findAll).not.toHaveBeenCalled();
    expect(releaseEscrowToMerchant).not.toHaveBeenCalled();
    expect(MerchantRelease.create).not.toHaveBeenCalled();
  });

  test('deducts processed partial refunds before releasing remaining escrow', async () => {
    Refund.findAll.mockResolvedValue([
      { amount_minor: '25000' }
    ]);

    const result = await releaseOneEligibleOrder(41, now);

    expect(releaseEscrowToMerchant).toHaveBeenCalledWith({
      releaseId: expect.stringMatching(/^ORDER-41-/),
      amountMinor: 75000,
      currencyCode: 'NGN'
    }, { transaction });
    expect(MerchantRelease.create).toHaveBeenCalledWith(expect.objectContaining({
      order_id: 41,
      amount_minor: 75000,
      currency_code: 'NGN',
      status: 'RELEASED_TO_PAYABLE'
    }), { transaction });
    expect(result.released).toBe(true);
  });

  test('refuses to release when captured payments do not equal the order total', async () => {
    Payment.findAll.mockResolvedValue([
      { amount_minor: '90000', currency_code: 'NGN' }
    ]);

    await expect(releaseOneEligibleOrder(41, now)).rejects.toMatchObject({
      statusCode: 409
    });
    expect(releaseEscrowToMerchant).not.toHaveBeenCalled();
    expect(MerchantRelease.create).not.toHaveBeenCalled();
  });

  test('records manual delivery in the same transaction as the order update', async () => {
    const order = makeOrder();
    order.delivered_at = null;
    order.update = jest.fn(async (values) => Object.assign(order, values));
    Order.findByPk.mockResolvedValue(order);

    const result = await markOrderDelivered({ orderId: 41, adminUserId: 12 });

    expect(result.fulfilment_status).toBe('DELIVERED');
    expect(enqueueFinancialAudit).toHaveBeenCalledWith(expect.objectContaining({
      transaction,
      adminUserId: 12,
      action: 'ORDER_MARKED_DELIVERED',
      entityType: 'ORDER',
      entityId: 41
    }));
  });

});
