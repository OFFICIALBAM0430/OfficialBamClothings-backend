'use strict';

jest.mock('../config/database', () => ({
  sequelize: { transaction: jest.fn() }
}));
jest.mock('../models', () => ({
  Order: { findAll: jest.fn(), findByPk: jest.fn() },
  Payment: { update: jest.fn() },
  StockReservation: { findAll: jest.fn() },
  Inventory: { findByPk: jest.fn() }
}));
jest.mock('../services/notification-outbox.service', () => ({
  enqueueNotification: jest.fn().mockResolvedValue(undefined)
}));

const { sequelize } = require('../config/database');
const { Order, Payment, StockReservation } = require('../models');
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
