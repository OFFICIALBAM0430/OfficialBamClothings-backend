'use strict';

jest.mock('../config/database', () => ({
  sequelize: {
    transaction: jest.fn(async (...args) => args[args.length - 1]({
      LOCK: { UPDATE: 'UPDATE' }
    })),
    fn: jest.fn(),
    col: jest.fn()
  }
}));

jest.mock('../models', () => ({
  WebhookEvent: {
    findOrCreate: jest.fn(),
    findAll: jest.fn(),
    findByPk: jest.fn(),
    update: jest.fn(),
    findOne: jest.fn()
  }
}));

jest.mock('../services/supplier-transfer.service', () => ({ handleProviderTransferEvent: jest.fn() }));
jest.mock('../services/refund.service', () => ({ handleProviderRefundEvent: jest.fn() }));
jest.mock('../services/paystack.service', () => ({ verifyAndRecordPayment: jest.fn() }));
jest.mock('../services/shipment.service', () => ({ handleTrackingWebhook: jest.fn() }));

const { Op } = require('sequelize');
const { WebhookEvent } = require('../models');
const transfers = require('../services/supplier-transfer.service');
const refunds = require('../services/refund.service');
const payments = require('../services/paystack.service');
const shipments = require('../services/shipment.service');
const { enqueueWebhookEvent, deliverWebhookEvents, normalizeEvent, getWebhookInboxHealth } = require('../services/webhook-inbox.service');

describe('durable webhook inbox', () => {
  beforeEach(() => jest.clearAllMocks());

  test('measures backlog age from pending and processing events, not old failed events', async () => {
    WebhookEvent.findAll
      .mockResolvedValueOnce([{ provider: 'PAYSTACK', status: 'FAILED', count: '4' }])
      .mockResolvedValueOnce([{ id: 'failed-1', provider: 'PAYSTACK', event_type: 'charge.success', attempts: 12, last_error_code: 'Error', received_at: new Date() }]);
    WebhookEvent.findOne.mockResolvedValue({
      id: 'pending-1', provider: 'PAYSTACK', event_type: 'charge.success', status: 'PENDING',
      received_at: new Date(Date.now() - 60_000), attempts: 1
    });
    const result = await getWebhookInboxHealth();
    expect(WebhookEvent.findOne).toHaveBeenCalledWith(expect.objectContaining({
      where: { status: { [Op.in]: ['PENDING', 'PROCESSING'] } }
    }));
    expect(result.oldest_pending.status).toBe('PENDING');
    expect(result.recent_failed).toHaveLength(1);
  });

  test('stores only allowlisted Paystack fields and deduplicates exact provider payloads', async () => {
    const rawBody = Buffer.from(JSON.stringify({
      event: 'transfer.success',
      data: {
        id: 123,
        reference: 'obcsp-1-test',
        amount: 5000,
        currency: 'NGN',
        status: 'success',
        recipient: { recipient_code: 'RCP_test', details: { account_number: '1234567890' } },
        customer: { email: 'private@example.com' }
      }
    }));
    WebhookEvent.findOrCreate.mockResolvedValue([{ id: 'evt-1', status: 'PENDING' }, true]);
    const result = await enqueueWebhookEvent({
      provider: 'PAYSTACK',
      rawBody,
      event: JSON.parse(rawBody.toString())
    });
    expect(result).toEqual({ id: 'evt-1', duplicate: false, status: 'PENDING' });
    const defaults = WebhookEvent.findOrCreate.mock.calls[0][0].defaults;
    expect(defaults.payload.data).toEqual({
      id: 123, reference: 'obcsp-1-test', amount: 5000, currency: 'NGN',
      status: 'success', recipient: { recipient_code: 'RCP_test' }
    });
    expect(JSON.stringify(defaults.payload)).not.toContain('1234567890');
    expect(JSON.stringify(defaults.payload)).not.toContain('private@example.com');
  });

  test('keeps only shipment tracking fields and strips sender/recipient details', () => {
    const payload = normalizeEvent('AFTERSHIP', {
      event: 'tracking_update',
      msg: {
        id: 'tracking-1', tracking_number: 'TRACK1', tag: 'InTransit',
        recipient_name: 'Private Name', recipient_phone: '123456',
        checkpoints: [{
          hash: 'hash-1', checkpoint_time: '2026-12-06T10:00:00Z',
          tag: 'InTransit', message: 'In transit', location: 'Lagos',
          recipient_address: 'Private address'
        }]
      }
    });
    expect(payload.msg).toEqual({
      id: 'tracking-1', tracking_number: 'TRACK1', tag: 'InTransit',
      checkpoints: [{
        hash: 'hash-1', checkpoint_time: '2026-12-06T10:00:00Z',
        tag: 'InTransit', message: 'In transit', location: 'Lagos'
      }]
    });
    expect(JSON.stringify(payload)).not.toContain('Private');
  });

  test('uses signed event names as authoritative transfer statuses', async () => {
    const rawBody = Buffer.from('signed');
    WebhookEvent.findAll.mockResolvedValue([{ id: 'evt-2' }]);
    const claimed = { id: 'evt-2', provider: 'PAYSTACK', payload: {
      event: 'transfer.reversed',
      data: { reference: 'ref-2', amount: 1000, currency: 'NGN', status: 'success' }
    }, status: 'PENDING', next_attempt_at: new Date(Date.now() - 1000), lock_token: 'lease-token', attempts: 1, update: jest.fn() };
    WebhookEvent.findByPk.mockResolvedValue(claimed);
    WebhookEvent.update.mockResolvedValue([1]);
    transfers.handleProviderTransferEvent.mockResolvedValue({});
    const result = await deliverWebhookEvents();
    expect(transfers.handleProviderTransferEvent).toHaveBeenCalledWith(expect.objectContaining({ status: 'reversed' }));
    expect(WebhookEvent.update).toHaveBeenCalledWith(expect.objectContaining({ status: 'PROCESSED', lock_token: null }), { where: { id: 'evt-2', status: 'PROCESSING', lock_token: expect.any(String) } });
    expect(result.processed).toBe(1);
  });

  test('dispatches refund and payment events to their existing domain services', async () => {
    const refund = { id: 'evt-r', provider: 'PAYSTACK', payload: { event: 'refund.processed', data: { reference: 'rf-1' } }, status: 'PENDING', next_attempt_at: new Date(Date.now() - 1000), lock_token: 'lease-token', attempts: 1, update: jest.fn() };
    const charge = { id: 'evt-c', provider: 'PAYSTACK', payload: { event: 'charge.success', data: { reference: 'pay-1' } }, status: 'PENDING', next_attempt_at: new Date(Date.now() - 1000), attempts: 1, update: jest.fn() };
    WebhookEvent.findAll.mockResolvedValue([{ id: 'evt-r' }, { id: 'evt-c' }]);
    WebhookEvent.findByPk.mockResolvedValueOnce(refund).mockResolvedValueOnce(charge);
    WebhookEvent.update.mockResolvedValue([1]);
    refunds.handleProviderRefundEvent.mockResolvedValue({});
    payments.verifyAndRecordPayment.mockResolvedValue({});
    const result = await deliverWebhookEvents();
    expect(refunds.handleProviderRefundEvent).toHaveBeenCalledWith(expect.objectContaining({ status: 'processed' }));
    expect(payments.verifyAndRecordPayment).toHaveBeenCalledWith({ reference: 'pay-1' });
    expect(result.processed).toBe(2);
  });

  test('dispatches AfterShip tracking events to shipment service', async () => {
    const event = { id: 'evt-a', provider: 'AFTERSHIP', payload: { event: 'tracking_update', ts: 123, msg: { id: 'track-1' } }, status: 'PENDING', next_attempt_at: new Date(Date.now() - 1000), attempts: 1, update: jest.fn() };
    WebhookEvent.findAll.mockResolvedValue([{ id: 'evt-a' }]);
    WebhookEvent.findByPk.mockResolvedValue(event);
    WebhookEvent.update.mockResolvedValue([1]);
    shipments.handleTrackingWebhook.mockResolvedValue({});
    const result = await deliverWebhookEvents();
    expect(shipments.handleTrackingWebhook).toHaveBeenCalledWith(event.payload);
    expect(result.processed).toBe(1);
  });

  test('retries failed events and leaves them visible for operations', async () => {
    const event = { id: 'evt-f', provider: 'PAYSTACK', payload: { event: 'transfer.success', data: {} }, status: 'PENDING', next_attempt_at: new Date(Date.now() - 1000), lock_token: 'lease-token', attempts: 1, update: jest.fn() };
    WebhookEvent.findAll.mockResolvedValue([{ id: 'evt-f' }]);
    WebhookEvent.findByPk.mockResolvedValue(event);
    WebhookEvent.update.mockResolvedValue([1]);
    transfers.handleProviderTransferEvent.mockRejectedValue(new Error('temporary'));
    const result = await deliverWebhookEvents();
    expect(result.processed).toBe(0);
    expect(WebhookEvent.update).toHaveBeenLastCalledWith(expect.objectContaining({
      status: 'FAILED', locked_until: null, last_error_code: 'Error'
    }), { where: { id: 'evt-f', status: 'PROCESSING', lock_token: expect.any(String) } });
  });
});
