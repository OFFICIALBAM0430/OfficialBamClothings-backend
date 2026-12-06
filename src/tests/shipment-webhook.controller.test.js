'use strict';

jest.mock('../services/shipment.service', () => ({
  handleTrackingWebhook: jest.fn()
}));

jest.mock('../services/webhook-inbox.service', () => ({
  enqueueWebhookEvent: jest.fn()
}));

jest.mock('../config/aftership', () => ({
  verifyWebhookSignature: jest.fn()
}));

const service = require('../services/shipment.service');
const inbox = require('../services/webhook-inbox.service');
const aftership = require('../config/aftership');
const controller = require('../controllers/shipment.controller');

const makeResponse = () => {
  const res = { status: jest.fn(), json: jest.fn() };
  res.status.mockReturnValue(res);
  res.json.mockReturnValue(res);
  return res;
};

describe('AfterShip webhook controller', () => {
  const previous = process.env.WEBHOOK_INBOX_ENABLED;
  beforeEach(() => {
    jest.clearAllMocks();
    process.env.WEBHOOK_INBOX_ENABLED = 'true';
    aftership.verifyWebhookSignature.mockReturnValue(true);
    inbox.enqueueWebhookEvent.mockResolvedValue({ id: 'evt-1', duplicate: false });
    service.handleTrackingWebhook.mockResolvedValue({ processed: true });
  });

  afterAll(() => {
    if (previous === undefined) delete process.env.WEBHOOK_INBOX_ENABLED;
    else process.env.WEBHOOK_INBOX_ENABLED = previous;
  });

  test('rejects non-object AfterShip JSON before dispatch', async () => {
    const body = Buffer.from('null');
    const req = { body, get: jest.fn().mockReturnValue('valid-signature') };
    const res = makeResponse();
    await controller.webhook(req, res);
    expect(res.status).toHaveBeenCalledWith(400);
    expect(inbox.enqueueWebhookEvent).not.toHaveBeenCalled();
  });

  test('stores a signature-verified tracking event in the durable inbox', async () => {
    const event = {
      event: 'tracking_update',
      msg: { id: 'track-1', tracking_number: 'TRACK1', tag: 'InTransit' }
    };
    const body = Buffer.from(JSON.stringify(event));
    const req = { body, get: jest.fn().mockReturnValue('valid-signature') };
    const res = makeResponse();

    await controller.webhook(req, res);

    expect(aftership.verifyWebhookSignature).toHaveBeenCalledWith('valid-signature', body);
    expect(inbox.enqueueWebhookEvent).toHaveBeenCalledWith({
      provider: 'AFTERSHIP', rawBody: body, event
    });
    expect(service.handleTrackingWebhook).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(200);
  });

  test('returns a clear success response when synchronous processing finds no shipment', async () => {
    process.env.WEBHOOK_INBOX_ENABLED = 'false';
    service.handleTrackingWebhook.mockResolvedValue({ ignored: true });
    const body = Buffer.from(JSON.stringify({ event: 'tracking_update', msg: {} }));
    const req = { body, get: jest.fn().mockReturnValue('valid-signature') };
    const res = makeResponse();

    await controller.webhook(req, res);

    expect(service.handleTrackingWebhook).toHaveBeenCalledWith({ event: 'tracking_update', msg: {} });
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({
      success: true,
      message: 'Tracking event received; no matching shipment was found.',
      data: { processed: false, ignored: true }
    });
  });

  test('confirms synchronous processing when a shipment update is handled', async () => {
    process.env.WEBHOOK_INBOX_ENABLED = 'false';
    const body = Buffer.from(JSON.stringify({
      event: 'tracking_update',
      msg: { id: 'track-1', tracking_number: 'TRACK1', tag: 'InTransit' }
    }));
    const req = { body, get: jest.fn().mockReturnValue('valid-signature') };
    const res = makeResponse();

    await controller.webhook(req, res);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({
      success: true,
      message: 'Tracking update processed.',
      data: { processed: true }
    });
  });

  test('asks AfterShip to retry if the event cannot be durably recorded', async () => {
    inbox.enqueueWebhookEvent.mockRejectedValue(new Error('database unavailable'));
    const body = Buffer.from(JSON.stringify({ event: 'tracking_update', msg: {} }));
    const req = { body, get: jest.fn().mockReturnValue('valid-signature') };
    const res = makeResponse();

    await controller.webhook(req, res);

    expect(res.status).toHaveBeenCalledWith(500);
    expect(service.handleTrackingWebhook).not.toHaveBeenCalled();
  });

  test('rejects invalid signatures before attempting persistence', async () => {
    aftership.verifyWebhookSignature.mockReturnValue(false);
    const body = Buffer.from('{}');
    const req = { body, get: jest.fn().mockReturnValue('invalid-signature') };
    const res = makeResponse();

    await controller.webhook(req, res);

    expect(res.status).toHaveBeenCalledWith(401);
    expect(inbox.enqueueWebhookEvent).not.toHaveBeenCalled();
    expect(service.handleTrackingWebhook).not.toHaveBeenCalled();
  });
});
