'use strict';

jest.mock('../config/database', () => ({ sequelize: {} }));
jest.mock('../models', () => ({
  Order: {},
  Shipment: {},
  ShipmentCheckpoint: {},
  MerchantRelease: {}
}));
jest.mock('../services/notification-outbox.service', () => ({
  enqueueNotification: jest.fn()
}));
jest.mock('../services/operational-alert.service', () => ({
  sendOperationalAlert: jest.fn().mockResolvedValue({ skipped: true, reason: 'disabled' })
}));
jest.mock('../config/aftership', () => ({ createTracking: jest.fn() }));

const { handleTrackingWebhook } = require('../services/shipment.service');
const { sendOperationalAlert } = require('../services/operational-alert.service');

describe('AfterShip pending-time webhook handling', () => {
  beforeEach(() => jest.clearAllMocks());

  test('routes pending-time events to the operational alert service without changing shipment state', async () => {
    const result = await handleTrackingWebhook({
      event: 'tracking_pending_time',
      event_id: 'pending-event-1',
      msg: { tracking_number: 'TRACK-REDACTED', tag: 'Pending' }
    });

    expect(sendOperationalAlert).toHaveBeenCalledWith({
      event: 'AFTERSHIP_TRACKING_PENDING_TIME',
      summary: 'AfterShip reports a shipment has remained in Pending status beyond the configured threshold. Review the AfterShip dashboard and confirm the carrier has received the parcel.',
      errorCode: 'SHIPMENT_PENDING_THRESHOLD'
    });
    expect(result).toEqual({ processed: true, pendingTimeAlert: true });
  });

  test('ignores unrelated event types without raising an operational alert', async () => {
    const result = await handleTrackingWebhook({ event: 'edd_revise', msg: {} });

    expect(result).toEqual({ ignored: true });
    expect(sendOperationalAlert).not.toHaveBeenCalled();
  });
});
