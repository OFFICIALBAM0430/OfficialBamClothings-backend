'use strict';

jest.mock('../config/database', () => ({
  sequelize: {
    transaction: jest.fn(),
    fn: jest.fn((...args) => args),
    col: jest.fn((value) => value)
  }
}));
jest.mock('../services/email-notification-outbox.service', () => ({ enqueueEmailNotification: jest.fn() }));
jest.mock('../models', () => ({
  NotificationOutbox: {
    create: jest.fn(), findOrCreate: jest.fn(), findAll: jest.fn(),
    findOne: jest.fn(), findByPk: jest.fn()
  },
  Notification: { findOrCreate: jest.fn() }
}));

const { sequelize } = require('../config/database');
const { NotificationOutbox, Notification } = require('../models');
const service = require('../services/notification-outbox.service');
const { enqueueEmailNotification } = require('../services/email-notification-outbox.service');

describe('notification outbox', () => {
  beforeEach(() => jest.clearAllMocks());

  test('requires a live parent transaction', async () => {
    await expect(service.enqueueNotification({
      userId: 4, type: 'ORDER_SHIPPED', title: 'Shipped', message: 'On its way',
      dedupeKey: 'shipment:1'
    })).rejects.toThrow('live parent database transaction');
    expect(NotificationOutbox.findOrCreate).not.toHaveBeenCalled();
  });

  test('enqueues idempotently in the business transaction', async () => {
    const transaction = { finished: null };
    NotificationOutbox.findOrCreate.mockResolvedValue([{ id: 'outbox-1' }, true]);
    await service.enqueueNotification({
      transaction, userId: 4, type: 'ORDER_SHIPPED', title: 'Shipped',
      message: 'On its way', data: { order_id: '1' }, dedupeKey: 'shipment:1'
    });
    expect(enqueueEmailNotification).toHaveBeenCalledWith(expect.objectContaining({ transaction, userId: 4, type: 'ORDER_SHIPPED', dedupeKey: 'shipment:1' }));
    expect(NotificationOutbox.findOrCreate).toHaveBeenCalledWith(expect.objectContaining({
      where: { dedupe_key: 'shipment:1' },
      defaults: expect.objectContaining({ user_id: 4, type: 'ORDER_SHIPPED' }),
      transaction
    }));
  });

  test('creates the in-app notification and marks the outbox delivered atomically', async () => {
    const transaction = { LOCK: { UPDATE: 'UPDATE' } };
    const event = {
      id: 'outbox-2', status: 'PENDING', attempts: 0, next_attempt_at: new Date(0),
      user_id: 4, type: 'ORDER_SHIPPED', title: 'Shipped', message: 'On its way',
      data: { order_id: '1' }, dedupe_key: 'shipment:1',
      update: jest.fn().mockResolvedValue(undefined)
    };
    NotificationOutbox.findAll.mockResolvedValue([{ id: 'outbox-2' }]);
    NotificationOutbox.findByPk.mockResolvedValue(event);
    sequelize.transaction.mockImplementation(async (callback) => callback(transaction));
    Notification.findOrCreate.mockResolvedValue([{ id: 'notification-1' }, true]);

    const result = await service.deliverNotificationOutbox({ now: new Date() });

    expect(Notification.findOrCreate).toHaveBeenCalledWith(expect.objectContaining({
      where: { dedupe_key: 'shipment:1' }, transaction
    }));
    expect(event.update).toHaveBeenCalledWith(expect.objectContaining({
      status: 'DELIVERED'
    }), { transaction });
    expect(result.delivered).toBe(1);
  });

  test('health output reports only operational fields', async () => {
    NotificationOutbox.findAll.mockResolvedValue([
      { status: 'PENDING', count: '3' },
      { status: 'FAILED', count: '1' }
    ]);
    NotificationOutbox.findOne.mockResolvedValue({ id: '1', created_at: new Date() });
    NotificationOutbox.findAll.mockResolvedValueOnce([
      { status: 'PENDING', count: '3' }, { status: 'FAILED', count: '1' }
    ]).mockResolvedValueOnce([
      { id: 'bad-1', type: 'ORDER_SHIPPED', attempts: 10, last_error_code: 'DatabaseError', created_at: new Date() }
    ]);
    const health = await service.getNotificationOutboxHealth();
    expect(health.counts).toEqual({ PENDING: 3, DELIVERED: 0, FAILED: 1 });
    expect(health.recent_failed[0]).toEqual(expect.objectContaining({
      id: 'bad-1', type: 'ORDER_SHIPPED', attempts: 10
    }));
    expect(health.recent_failed[0]).not.toHaveProperty('message');
  });
});