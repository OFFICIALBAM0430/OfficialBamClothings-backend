'use strict';

jest.mock('../config/database', () => ({
  sequelize: {
    transaction: jest.fn(),
    fn: jest.fn((...args) => args),
    col: jest.fn((value) => value)
  }
}));
jest.mock('../models', () => ({
  EmailNotificationOutbox: { findOrCreate: jest.fn(), findAll: jest.fn(), findOne: jest.fn(), findByPk: jest.fn(), update: jest.fn(), count: jest.fn() },
  User: { findByPk: jest.fn() },
  NotificationPreference: { findOne: jest.fn() }
}));
jest.mock('../config/email', () => ({
  sendTransactionalEmail: jest.fn(),
  escapeHtml: (value = '') => String(value).replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[character]))
}));

const { sequelize } = require('../config/database');
const { EmailNotificationOutbox, User, NotificationPreference } = require('../models');
const { sendTransactionalEmail } = require('../config/email');
const service = require('../services/email-notification-outbox.service');

describe('Brevo email notification outbox', () => {
  beforeEach(() => jest.clearAllMocks());

  test('reports expired processing leases separately from active email deliveries', async () => {
    EmailNotificationOutbox.findAll
      .mockResolvedValueOnce([{ status: 'PROCESSING', count: '2' }])
      .mockResolvedValueOnce([]);
    EmailNotificationOutbox.findOne
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: 'stale-1', created_at: new Date(Date.now() - 360_000) });
    EmailNotificationOutbox.count.mockResolvedValue(1);
    const result = await service.getEmailNotificationOutboxHealth();
    expect(result.counts.PROCESSING).toBe(2);
    expect(result.stale_processing_count).toBe(1);
    expect(result.oldest_stale_processing_age_seconds).toBeGreaterThanOrEqual(360);
  });

  test('requires the originating business transaction', async () => {
    await expect(service.enqueueEmailNotification({
      userId: 1, type: 'ORDER_PLACED', title: 'Order', message: 'Placed', dedupeKey: 'order:1'
    })).rejects.toThrow('live parent database transaction');
  });

  test('enqueues supported transactional events idempotently', async () => {
    const transaction = { finished: null };
    EmailNotificationOutbox.findOrCreate.mockResolvedValue([{ id: 'email-1' }, true]);
    await service.enqueueEmailNotification({
      transaction, userId: 1, type: 'ORDER_PLACED', title: 'Order placed',
      message: 'Your order is confirmed.', data: { order_id: '100' }, dedupeKey: 'order:100'
    });
    expect(EmailNotificationOutbox.findOrCreate).toHaveBeenCalledWith(expect.objectContaining({
      where: { dedupe_key: 'order:100' }, transaction,
      defaults: expect.objectContaining({ user_id: 1, type: 'ORDER_PLACED' })
    }));
  });

  test('sends only to verified customer email and marks the event delivered', async () => {
    const transaction = { LOCK: { UPDATE: 'UPDATE' } };
    const row = {
      id: 'email-1', status: 'PENDING', attempts: 0, next_attempt_at: new Date(0),
      user_id: 1, type: 'ORDER_PLACED', title: 'Order <placed>',
      message: 'Your order is ready.', data: { order_id: '100' },
      update: jest.fn().mockResolvedValue(undefined)
    };
    EmailNotificationOutbox.findAll.mockResolvedValue([{ id: 'email-1' }]);
    EmailNotificationOutbox.findByPk.mockResolvedValue(row);
    NotificationPreference.findOne.mockResolvedValue(null);
    User.findByPk.mockResolvedValue({
      id: 1, email: 'customer@example.com', email_verified_at: new Date(),
      first_name: 'Test', last_name: 'Customer'
    });
    sequelize.transaction.mockImplementation(async (callback) => callback(transaction));
    sendTransactionalEmail.mockResolvedValue({ messageId: 'brevo-message-1' });

    const result = await service.deliverEmailNotificationOutbox({ now: new Date() });
    expect(sendTransactionalEmail).toHaveBeenCalledWith(expect.objectContaining({
      to: 'customer@example.com',
      subject: 'Order <placed>',
      htmlContent: expect.stringContaining('Order &lt;placed&gt;')
    }));
    expect(row.update).toHaveBeenCalledWith(expect.objectContaining({ status: 'PROCESSING' }), { transaction });
    expect(EmailNotificationOutbox.update).toHaveBeenCalledWith(expect.objectContaining({
      status: 'DELIVERED', attempts: 1
    }), { where: { id: 'email-1', status: 'PROCESSING' } });
    expect(result.delivered).toBe(1);
  });

  test('keeps essential payment emails enabled even when shipping updates are disabled', async () => {
    const transaction = { LOCK: { UPDATE: 'UPDATE' } };
    const row = {
      id: 'email-payment', status: 'PENDING', attempts: 0, next_attempt_at: new Date(0),
      user_id: 4, type: 'PAYMENT_SUCCESS', title: 'Payment successful',
      message: 'Your payment is confirmed.', data: {},
      update: jest.fn().mockResolvedValue(undefined)
    };
    EmailNotificationOutbox.findAll.mockResolvedValue([{ id: 'email-payment' }]);
    EmailNotificationOutbox.findByPk.mockResolvedValue(row);
    User.findByPk.mockResolvedValue({
      id: 4, email: 'customer@example.com', email_verified_at: new Date(),
      first_name: 'Test', last_name: 'Customer'
    });
    sequelize.transaction.mockImplementation(async (callback) => callback(transaction));
    sendTransactionalEmail.mockResolvedValue({ messageId: 'brevo-payment-1' });

    const result = await service.deliverEmailNotificationOutbox({ now: new Date() });
    expect(NotificationPreference.findOne).not.toHaveBeenCalled();
    expect(sendTransactionalEmail).toHaveBeenCalled();
    expect(result.delivered).toBe(1);
  });

  test('skips optional shipment emails when the customer opts out', async () => {
    const transaction = { LOCK: { UPDATE: 'UPDATE' } };
    const row = {
      id: 'email-shipping', status: 'PENDING', attempts: 0, next_attempt_at: new Date(0),
      user_id: 3, type: 'SHIPMENT_IN_TRANSIT',
      update: jest.fn().mockResolvedValue(undefined)
    };
    EmailNotificationOutbox.findAll.mockResolvedValue([{ id: 'email-shipping' }]);
    EmailNotificationOutbox.findByPk.mockResolvedValue(row);
    User.findByPk.mockResolvedValue({
      id: 3, email: 'customer@example.com', email_verified_at: new Date()
    });
    NotificationPreference.findOne.mockResolvedValue({ email_shipping_updates: false });
    sequelize.transaction.mockImplementation(async (callback) => callback(transaction));

    const result = await service.deliverEmailNotificationOutbox({ now: new Date() });
    expect(sendTransactionalEmail).not.toHaveBeenCalled();
    expect(row.update).toHaveBeenCalledWith({ status: 'SKIPPED', attempts: 1 }, { transaction });
    expect(result.results[0].skipped).toBe(true);
  });

  test('does not send email to an unverified address', async () => {
    const transaction = { LOCK: { UPDATE: 'UPDATE' } };
    const row = {
      id: 'email-2', status: 'PENDING', attempts: 0, next_attempt_at: new Date(0),
      user_id: 2, update: jest.fn().mockResolvedValue(undefined)
    };
    EmailNotificationOutbox.findAll.mockResolvedValue([{ id: 'email-2' }]);
    EmailNotificationOutbox.findByPk.mockResolvedValue(row);
    User.findByPk.mockResolvedValue({ email: 'pending@example.com', email_verified_at: null });
    sequelize.transaction.mockImplementation(async (callback) => callback(transaction));

    const result = await service.deliverEmailNotificationOutbox({ now: new Date() });
    expect(sendTransactionalEmail).not.toHaveBeenCalled();
    expect(row.update).toHaveBeenCalledWith({ status: 'SKIPPED', attempts: 1 }, { transaction });
    expect(result.results[0].skipped).toBe(true);
  });
});
