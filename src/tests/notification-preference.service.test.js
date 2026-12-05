'use strict';

jest.mock('../models', () => ({ NotificationPreference: { findOrCreate: jest.fn() } }));
const { NotificationPreference } = require('../models');
const service = require('../services/notification-preference.service');

describe('notification preferences', () => {
  beforeEach(() => jest.clearAllMocks());

  test('defaults optional shipment emails to enabled', async () => {
    NotificationPreference.findOrCreate.mockResolvedValue([{
      email_shipping_updates: true
    }, true]);
    await expect(service.getNotificationPreferences(12)).resolves.toEqual({
      email_shipping_updates: true,
      essential_transactional_emails: true
    });
  });

  test('allows a customer to opt out of shipment emails', async () => {
    const row = {
      email_shipping_updates: true,
      update: jest.fn(async (values) => Object.assign(row, values))
    };
    NotificationPreference.findOrCreate.mockResolvedValue([row, false]);
    await expect(service.updateNotificationPreferences(12, {
      email_shipping_updates: false
    })).resolves.toEqual({
      email_shipping_updates: false,
      essential_transactional_emails: true
    });
  });

  test('rejects non-boolean preference values', async () => {
    await expect(service.updateNotificationPreferences(12, {
      email_shipping_updates: 'false'
    })).rejects.toMatchObject({ statusCode: 400 });
    expect(NotificationPreference.findOrCreate).not.toHaveBeenCalled();
  });

  test('rejects unsupported preference fields', async () => {
    await expect(service.updateNotificationPreferences(12, {
      marketing_emails: false
    })).rejects.toMatchObject({ statusCode: 400 });
  });
});
