'use strict';

jest.mock('../services/paystack.service', () => ({
  verifyWebhookSignature: jest.fn()
}));

jest.mock('../services/refund.service', () => ({
  handleProviderRefundEvent: jest.fn()
}));

jest.mock('../services/supplier-transfer.service', () => ({
  handleProviderTransferEvent: jest.fn()
}));

const paymentService = require('../services/paystack.service');
const supplierTransferService = require('../services/supplier-transfer.service');
const refundService = require('../services/refund.service');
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
});
