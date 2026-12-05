'use strict';

jest.mock('../models', () => ({
  Notification: {
    create: jest.fn(),
    findOrCreate: jest.fn(),
    findAndCountAll: jest.fn(),
    count: jest.fn(),
    findOne: jest.fn(),
    update: jest.fn()
  }
}));

const { Notification } = require('../models');
const service = require('../services/notification.service');

describe('notification service', () => {
  beforeEach(() => jest.clearAllMocks());

  test('creates an idempotent notification using its deduplication key', async () => {
    const row = { id: '10', type: 'PAYMENT_SUCCESS' };
    Notification.findOrCreate.mockResolvedValue([row, true]);
    await expect(service.createNotification({
      userId: '7',
      type: 'PAYMENT_SUCCESS',
      title: 'Payment confirmed',
      message: 'Your payment succeeded.',
      data: { order_id: '4' },
      dedupeKey: 'payment-success:4'
    })).resolves.toBe(row);
    expect(Notification.findOrCreate).toHaveBeenCalledWith(expect.objectContaining({
      where: { dedupe_key: 'payment-success:4' }
    }));
    expect(Notification.create).not.toHaveBeenCalled();
  });

  test('limits notification page size and scopes results to the current user', async () => {
    Notification.findAndCountAll.mockResolvedValue({ count: 1, rows: [{ id: '1' }] });
    Notification.count.mockResolvedValue(3);
    const result = await service.listNotifications('user-9', { page: 1, limit: 500, unreadOnly: true });
    expect(result.limit).toBe(50);
    expect(result.unread_count).toBe(3);
    expect(Notification.findAndCountAll).toHaveBeenCalledWith(expect.objectContaining({
      where: { user_id: 'user-9', read_at: null },
      limit: 50
    }));
  });

  test('does not mark another user notification as read', async () => {
    Notification.findOne.mockResolvedValue(null);
    await expect(service.markNotificationRead('user-1', '99'))
      .rejects.toMatchObject({ statusCode: 404 });
    expect(Notification.findOne).toHaveBeenCalledWith({
      where: { id: '99', user_id: 'user-1' }
    });
  });

  test('marks all unread notifications for only the current user', async () => {
    Notification.update.mockResolvedValue([4]);
    await expect(service.markAllNotificationsRead('user-3'))
      .resolves.toEqual({ marked_read: 4 });
    expect(Notification.update).toHaveBeenCalledWith(
      expect.objectContaining({ read_at: expect.any(Date) }),
      { where: { user_id: 'user-3', read_at: null } }
    );
  });
});