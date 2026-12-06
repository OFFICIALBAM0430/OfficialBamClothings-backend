'use strict';

jest.mock('../services/paystack.service', () => ({
  verifyWebhookSignature: jest.fn(),
  verifyAndRecordPayment: jest.fn()
}));

jest.mock('../services/refund.service', () => ({
  handleProviderRefundEvent: jest.fn()
}));

jest.mock('../services/supplier-transfer.service', () => ({
  handleProviderTransferEvent: jest.fn()
}));

jest.mock('../services/webhook-inbox.service', () => ({
  enqueueWebhookEvent: jest.fn()
}));

const paymentService = require('../services/paystack.service');
const supplierTransferService = require('../services/supplier-transfer.service');
const refundService = require('../services/refund.service');
const webhookInbox = require('../services/webhook-inbox.service');
const controller = require('../controllers/payment.controller');

const makeResponse = () => {
  const res = {
    status: jest.fn(),
    json: jest.fn()
  };
  res.status.mockReturnValue(res);
  res.json.mockReturnValue(res);
  return res;
};

describe('Paystack payment webhook controller', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    paymentService.verifyWebhookSignature.mockReturnValue(true);
    supplierTransferService.handleProviderTransferEvent.mockResolvedValue({ ignored: false });
    refundService.handleProviderRefundEvent.mockResolvedValue({ ignored: false });
    webhookInbox.enqueueWebhookEvent.mockResolvedValue({ id: 'evt-1', duplicate: false, status: 'PENDING' });
  });


  test('rejects non-object Paystack JSON before dispatch', async () => {
    const body = Buffer.from('null');
    const req = { body, get: jest.fn().mockReturnValue('valid-signature') };
    const res = makeResponse();
    await controller.webhook(req, res);
    expect(res.status).toHaveBeenCalledWith(400);
    expect(webhookInbox.enqueueWebhookEvent).not.toHaveBeenCalled();
  });

  test('persists a signature-verified Paystack event in the durable inbox when enabled', async () => {
    const previous = process.env.WEBHOOK_INBOX_ENABLED;
    process.env.WEBHOOK_INBOX_ENABLED = 'true';
    const event = { event: 'charge.success', data: { reference: 'OBC-1' } };
    const body = Buffer.from(JSON.stringify(event));
    const req = { body, get: jest.fn().mockReturnValue('valid-signature') };
    const res = makeResponse();

    try {
      await controller.webhook(req, res);
      expect(webhookInbox.enqueueWebhookEvent).toHaveBeenCalledWith({
        provider: 'PAYSTACK', rawBody: body, event
      });
      expect(res.status).toHaveBeenCalledWith(200);
      expect(paymentService.verifyWebhookSignature).toHaveBeenCalledWith('valid-signature', body);
    } finally {
      if (previous === undefined) delete process.env.WEBHOOK_INBOX_ENABLED;
      else process.env.WEBHOOK_INBOX_ENABLED = previous;
    }
  });

  test('returns 500 when a verified Paystack event cannot be durably recorded', async () => {
    const previous = process.env.WEBHOOK_INBOX_ENABLED;
    process.env.WEBHOOK_INBOX_ENABLED = 'true';
    webhookInbox.enqueueWebhookEvent.mockRejectedValue(new Error('database unavailable'));
    const body = Buffer.from(JSON.stringify({ event: 'charge.success', data: { reference: 'OBC-2' } }));
    const req = { body, get: jest.fn().mockReturnValue('valid-signature') };
    const res = makeResponse();

    try {
      await controller.webhook(req, res);
      expect(res.status).toHaveBeenCalledWith(500);
      expect(paymentService.verifyAndRecordPayment).not.toHaveBeenCalled();
    } finally {
      if (previous === undefined) delete process.env.WEBHOOK_INBOX_ENABLED;
      else process.env.WEBHOOK_INBOX_ENABLED = previous;
    }
  });

  test('uses the signed transfer event name instead of a stale data.status value', async () => {
    const event = {
      event: 'transfer.reversed',
      data: {
        reference: 'obcsp-71-0123456789abcdef0123',
        amount: 25000,
        currency: 'NGN',
        status: 'success'
      }
    };
    const req = {
      body: Buffer.from(JSON.stringify(event)),
      get: jest.fn().mockReturnValue('valid-signature')
    };
    const res = makeResponse();

    await controller.webhook(req, res);

    expect(supplierTransferService.handleProviderTransferEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        reference: event.data.reference,
        status: 'reversed'
      })
    );
    expect(res.status).toHaveBeenCalledWith(200);
  });

  test('uses the signed refund event name instead of a stale data.status value', async () => {
    const event = {
      event: 'refund.processed',
      data: {
        reference: 'OBC-RF-41-TEST',
        amount: 25000,
        currency: 'NGN',
        status: 'pending'
      }
    };
    const req = {
      body: Buffer.from(JSON.stringify(event)),
      get: jest.fn().mockReturnValue('valid-signature')
    };
    const res = makeResponse();

    await controller.webhook(req, res);

    expect(refundService.handleProviderRefundEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        reference: event.data.reference,
        status: 'processed'
      })
    );
    expect(res.status).toHaveBeenCalledWith(200);
  });
});
