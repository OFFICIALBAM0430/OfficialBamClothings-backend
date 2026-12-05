'use strict';

const crypto = require('crypto');

const apiRequest = async (path, options = {}) => {
  const apiKey = process.env.AFTERSHIP_API_KEY;
  if (!apiKey) {
    const error = new Error('AfterShip is not configured. Set AFTERSHIP_API_KEY.');
    error.statusCode = 503;
    throw error;
  }
  const response = await fetch(`https://api.aftership.com/tracking/2026-07${path}`, {
    ...options,
    headers: {
      'as-api-key': apiKey,
      'Content-Type': 'application/json',
      ...(options.headers || {})
    },
    signal: AbortSignal.timeout(20000)
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || (payload.meta && payload.meta.code >= 400)) {
    const error = new Error('AfterShip could not complete the tracking request.');
    error.statusCode = response.status === 429 ? 503 : 502;
    error.providerStatus = response.status;
    throw error;
  }
  return payload.data || {};
};

const createTracking = async ({ trackingNumber, carrierSlug, orderId, orderNumber }) => apiRequest('/trackings', {
  method: 'POST',
  body: JSON.stringify({
    tracking_number: trackingNumber,
    ...(carrierSlug ? { slug: carrierSlug } : {}),
    order_id: String(orderId),
    order_number: orderNumber,
    title: orderNumber
  })
});

const verifyWebhookSignature = (signature, rawBody) => {
  const secret = process.env.AFTERSHIP_WEBHOOK_SECRET;
  if (!secret || !Buffer.isBuffer(rawBody) || !signature) return false;
  const expected = crypto.createHmac('sha256', secret).update(rawBody).digest();
  let supplied;
  try { supplied = Buffer.from(signature, 'base64'); } catch { return false; }
  return supplied.length === expected.length && crypto.timingSafeEqual(supplied, expected);
};

module.exports = { createTracking, verifyWebhookSignature };
