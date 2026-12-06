'use strict';

const crypto = require('crypto');

describe('AfterShip webhook signature verification', () => {
  const originalSecret = process.env.AFTERSHIP_WEBHOOK_SECRET;
  let aftership;

  beforeEach(() => {
    jest.resetModules();
    process.env.AFTERSHIP_WEBHOOK_SECRET = 'unit-test-aftership-webhook-secret';
    aftership = require('../config/aftership');
  });

  afterAll(() => {
    if (originalSecret === undefined) delete process.env.AFTERSHIP_WEBHOOK_SECRET;
    else process.env.AFTERSHIP_WEBHOOK_SECRET = originalSecret;
  });

  const sign = (body, secret = process.env.AFTERSHIP_WEBHOOK_SECRET) =>
    crypto.createHmac('sha256', secret).update(body).digest('base64');

  test('accepts the base64 HMAC-SHA256 signature for the exact raw request body', () => {
    const rawBody = Buffer.from(JSON.stringify({
      event: 'tracking_update',
      event_id: 'unit-test-event',
      msg: { tracking_number: 'TEST-TRACKING', tag: 'InTransit' }
    }));

    expect(aftership.verifyWebhookSignature(sign(rawBody), rawBody)).toBe(true);
  });

  test('rejects a signature when the request body has been changed', () => {
    const signedBody = Buffer.from('{"event":"tracking_update"}');
    const receivedBody = Buffer.from('{"event":"tracking_update","tampered":true}');

    expect(aftership.verifyWebhookSignature(sign(signedBody), receivedBody)).toBe(false);
  });

  test('rejects missing signatures and non-buffer bodies', () => {
    const rawBody = Buffer.from('{}');

    expect(aftership.verifyWebhookSignature(null, rawBody)).toBe(false);
    expect(aftership.verifyWebhookSignature(sign(rawBody), '{}')).toBe(false);
  });

  test('rejects a signature when no webhook secret is configured', () => {
    delete process.env.AFTERSHIP_WEBHOOK_SECRET;
    const rawBody = Buffer.from('{}');

    expect(aftership.verifyWebhookSignature(sign(rawBody, 'unused-secret'), rawBody)).toBe(false);
  });
});
