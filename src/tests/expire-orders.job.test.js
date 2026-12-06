'use strict';

jest.mock('../config/database', () => ({
  sequelize: { transaction: jest.fn() }
}));
jest.mock('../models', () => ({
  Order: { findAll: jest.fn(), findByPk: jest.fn() },
  Payment: { update: jest.fn() },
  StockReservation: { findAll: jest.fn() },
  Inventory: { findByPk: jest.fn() },
  Coupon: { findByPk: jest.fn() },
  CouponRedemption: { findOne: jest.fn() }
}));
jest.mock('../services/notification-outbox.service', () => ({
  enqueueNotification: jest.fn().mockResolvedValue(undefined)
}));

const { sequelize } = require('../config/database');
const { Order, Payment, StockReservation, Coupon, CouponRedemption } = require('../models');
const { enqueueNotification } = require('../services/notification-outbox.service');
const { expirePendingOrders } = require('../jobs/expire-orders.job');

describe('expire pending orders', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    const transaction = { LOCK: { UPDATE: 'UPDATE' } };
    sequelize.transaction.mockImplementation(async (callback) => callback(transaction));
    Order.findAll.mockResolvedValue([{ id: 41 }]);
    Order.findByPk.mockResolvedValue({
      id: 41,
      user_id: 17,
      order_number: 'OBC-41-TEST',
      order_status: 'PENDING_PAYMENT',
      payment_status: 'UNPAID',
      reservation_expires_at: new Date(Date.now() - 60_000),
      update: jest.fn().mockResolvedValue(undefined)
    });
    StockReservation.findAll.mockResolvedValue([]);
    Payment.update.mockResolvedValue([1]);
    CouponRedemption.findOne.mockResolvedValue(null);
  });

  test('queues order expired notification in the same transaction that releases reservations', async () => {
    const count = await expirePendingOrders();

    expect(count).toBe(1);
    expect(Payment.update).toHaveBeenCalledWith(
      { status: 'EXPIRED' },
      expect.objectContaining({ transaction: expect.any(Object) })
    );
    expect(enqueueNotification).toHaveBeenCalledWith(expect.objectContaining({
      transaction: expect.any(Object),
      userId: 17,
      type: 'ORDER_EXPIRED',
      dedupeKey: 'order-expired:41'
    }));
  });
});

  test('releases a reserved coupon use when an unpaid order expires', async () => {
    const redemption = { id: 8, coupon_id: 9, destroy: jest.fn().mockResolvedValue(undefined) };
    const coupon = { id: 9, usage_count: 3, update: jest.fn().mockResolvedValue(undefined) };
    CouponRedemption.findOne.mockResolvedValue(redemption);
    Coupon.findByPk.mockResolvedValue(coupon);

    const count = await expirePendingOrders();

    expect(count).toBe(1);
    expect(coupon.update).toHaveBeenCalledWith({ usage_count: 2 }, expect.objectContaining({ transaction: expect.any(Object) }));
    expect(redemption.destroy).toHaveBeenCalledWith(expect.objectContaining({ transaction: expect.any(Object) }));
  });
