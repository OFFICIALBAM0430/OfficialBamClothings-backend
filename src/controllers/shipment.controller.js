const service = require('../services/shipment.service');
const webhookInbox = require('../services/webhook-inbox.service');

const createShipment = async (req, res, next) => {
  try {
    const shipment = await service.createShipment({
      orderId: req.params.orderId,
      adminUserId: req.user.id,
      trackingNumber: req.body.tracking_number,
      carrierSlug: req.body.carrier_slug || null
    });
    return res.status(201).json({ success: true, message: 'Shipment registered with AfterShip.', data: shipment });
  } catch (error) { return next(error); }
};

const getOrderTracking = async (req, res, next) => {
  try {
    const shipments = await service.getOrderTracking({
      orderId: req.params.orderId,
      userId: req.user.id,
      isAdmin: ['ADMIN', 'SUPER_ADMIN'].includes(req.user.role)
    });
    return res.status(200).json({ success: true, data: shipments });
  } catch (error) { return next(error); }
};

const webhook = async (req, res) => {
  const aftership = require('../config/aftership');
  const signature = req.get('aftership-hmac-sha256');
  if (!aftership.verifyWebhookSignature(signature, req.body)) {
    return res.status(401).json({ success: false, message: 'Invalid AfterShip webhook signature.' });
  }
  let event;
  try { event = JSON.parse(req.body.toString('utf8')); }
  catch { return res.status(400).json({ success: false, message: 'Invalid webhook payload.' }); }
  if (!event || typeof event !== 'object' || Array.isArray(event) || typeof event.event !== 'string') {
    return res.status(400).json({ success: false, message: 'Invalid webhook event structure.' });
  }
  if (process.env.WEBHOOK_INBOX_ENABLED === 'true') {
    try {
      const result = await webhookInbox.enqueueWebhookEvent({ provider: 'AFTERSHIP', rawBody: req.body, event });
      return res.status(200).json({ success: true, message: result.duplicate ? 'Tracking event already received.' : 'Tracking event securely received.' });
    } catch (error) {
      console.error('AfterShip webhook inbox persistence failed:', error.name);
      return res.status(500).json({ success: false, message: 'Tracking event could not be durably recorded; provider may retry.' });
    }
  }
  try {
    const result = await service.handleTrackingWebhook(event);
    if (result && result.ignored) {
      return res.status(200).json({
        success: true,
        message: 'Tracking event received; no matching shipment was found.',
        data: { processed: false, ignored: true }
      });
    }
    return res.status(200).json({
      success: true,
      message: 'Tracking update processed.',
      data: { processed: true }
    });
  } catch (error) {
    console.error('AfterShip webhook processing failed:', error.name || 'WebhookProcessingError');
    return res.status(500).json({ success: false, message: 'Tracking update could not be processed.' });
  }
};

module.exports = { createShipment, getOrderTracking, webhook };
