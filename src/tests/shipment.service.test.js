'use strict';

jest.mock('../config/database', () => ({
  sequelize: { transaction: jest.fn() }
}));
jest.mock('../models', () => ({
  Order: { findByPk: jest.fn() },
  Shipment: { findOne: jest.fn(), findByPk: jest.fn(), findAll: jest.fn() },
  ShipmentCheckpoint: { findOrCreate: jest.fn() },
  MerchantRelease: { findOne: jest.fn() }
}));
jest.mock('../services/notification-outbox.service', () => ({
  enqueueNotification: jest.fn().mockResolvedValue(undefined)
}));
jest.mock('../config/aftership', () => ({}));

const { sequelize } = require('../config/database');
const { Order, Shipment, ShipmentCheckpoint } = require('../models');
const { enqueueNotification } = require('../services/notification-outbox.service');
const { handleTrackingWebhook } = require('../services/shipment.service');

describe('shipment tracking notifications', () => {
  const transaction = { LOCK: { UPDATE: 'UPDATE' } };
  let lockedShipment;

  beforeEach(() => {
    jest.clearAllMocks();
    sequelize.transaction.mockImplementation(async (callback) => callback(transaction));
    Shipment.findOne.mockResolvedValue({ id: 51, order_id: 41 });
    lockedShipment = {
      id: 51,
      order_id: 41,
      status: 'INFO_RECEIVED',
      last_event_at: null,
      delivered_at: null,
      estimated_delivery_at: null,
      tracking_url: null,
      update: jest.fn(async (values) => Object.assign(lockedShipment, values))
    };
    Shipment.findByPk.mockResolvedValue(lockedShipment);
    ShipmentCheckpoint.findOrCreate.mockResolvedValue([{}, true]);
    Order.findByPk.mockResolvedValue({
      id: 41,
      user_id: 17,
      order_number: 'OBC-41-TEST'
    });
  });

  test('queues an in-transit notification with the tracking state update transaction', async () => {
    const result = await handleTrackingWebhook({
      event: 'tracking_update',
      ts: Math.floor(Date.now() / 1000),
      msg: {
        id: 'aftership-51',
        tracking_number: 'TRACK-51',
        slug: 'dhl',
        tag: 'InTransit',
        updated_at: new Date().toISOString(),
        checkpoints: []
      }
    });

    expect(result.status).toBe('IN_TRANSIT');
    expect(lockedShipment.update).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'IN_TRANSIT' }),
      { transaction }
    );
    expect(enqueueNotification).toHaveBeenCalledWith(expect.objectContaining({
      transaction,
      userId: 17,
      type: 'SHIPMENT_IN_TRANSIT',
      data: expect.objectContaining({ order_id: '41', shipment_id: '51' }),
      dedupeKey: expect.stringMatching(/^shipment-status:51:IN_TRANSIT:/)
    }));
  });

  test('does not notify for stale carrier tracking events', async () => {
    lockedShipment.last_event_at = new Date(Date.now() + 60_000);
    await handleTrackingWebhook({
      event: 'tracking_update',
      ts: Math.floor(Date.now() / 1000) - 120,
      msg: {
        id: 'aftership-51',
        tracking_number: 'TRACK-51',
        slug: 'dhl',
        tag: 'OutForDelivery',
        updated_at: new Date(Date.now() - 120_000).toISOString(),
        checkpoints: []
      }
    });

    expect(lockedShipment.update).not.toHaveBeenCalled();
    expect(enqueueNotification).not.toHaveBeenCalled();
  });
});
