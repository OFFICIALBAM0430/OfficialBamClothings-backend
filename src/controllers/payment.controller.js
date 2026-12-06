const service = require('../services/paystack.service');
const refundService = require('../services/refund.service');
const supplierTransferService = require('../services/supplier-transfer.service');
const webhookInbox = require('../services/webhook-inbox.service');
const initialize = async (req, res, next) => {
  try {
    const data = await service.initializePayment({ userId: req.user.id, orderId: req.body.order_id });
    return res.status(200).json({ success: true, message: 'Payment initialized. Redirect the customer to the Paystack authorization URL.', data });
  } catch (error) { return next(error); }
};
const verify = async (req, res, next) => {
  try {
    const data = await service.verifyAndRecordPayment({ reference: req.params.reference, userId: req.user.id });
    return res.status(200).json({ success: true, data });
  } catch (error) { return next(error); }
};
const webhook = async (req, res) => {
  const signature = req.get('Paystack-Signature') || req.get('x-paystack-signature');
  if (!service.verifyWebhookSignature(signature, req.body)) {
    return res.status(401).json({ success: false, message: 'Invalid webhook signature.' });
  }
  let event;
  try { event = JSON.parse(req.body.toString('utf8')); }
  catch { return res.status(400).json({ success: false, message: 'Invalid webhook payload.' }); }
  if (!event || typeof event !== 'object' || Array.isArray(event) || typeof event.event !== 'string') {
    return res.status(400).json({ success: false, message: 'Invalid webhook event structure.' });
  }
  if (process.env.WEBHOOK_INBOX_ENABLED === 'true') {
    try {
      const result = await webhookInbox.enqueueWebhookEvent({ provider: 'PAYSTACK', rawBody: req.body, event });
      return res.status(200).json({ success: true, message: result.duplicate ? 'Webhook already received.' : 'Webhook securely received.' });
    } catch (error) {
      console.error('Paystack webhook inbox persistence failed:', error.name);
      return res.status(500).json({ success: false, message: 'Webhook could not be durably recorded; provider may retry.' });
    }
  }
  if (event.event && typeof event.event === 'string' && event.event.startsWith('transfer.') && event.data) {
    try {
      await supplierTransferService.handleProviderTransferEvent({
        ...event.data,
        // The signed event name is authoritative; data.status may be stale.
        status: event.event.slice('transfer.'.length).toLowerCase()
      });
    } catch (error) {
      console.error('Paystack supplier transfer webhook processing failed:', error.message);
      return res.status(500).json({ success: false, message: 'Supplier transfer webhook processing failed; provider may retry.' });
    }
  }
  if (event.event.startsWith('refund.') && event.data) {
    try {
      // The signed event name is authoritative; data.status can be stale.
      const eventStatus = event.event.slice('refund.'.length).replace(/-/g, '_').toLowerCase();
      await refundService.handleProviderRefundEvent({
        ...event.data,
        status: eventStatus
      });
    } catch (error) {
      console.error('Paystack refund webhook processing failed:', error.message);
      return res.status(500).json({ success: false, message: 'Refund webhook processing failed; provider may retry.' });
    }
  }
  if (event.event === 'charge.success' && event.data && event.data.reference) {
    try {
      await service.verifyAndRecordPayment({ reference: event.data.reference });
    } catch (error) {
      if (error.statusCode === 404) return res.status(200).json({ success: true, message: 'Webhook acknowledged; reference is not managed by this store.' });
      console.error('Paystack webhook payment processing failed:', error.message);
      return res.status(500).json({ success: false, message: 'Webhook processing failed; provider may retry.' });
    }
  }
  return res.status(200).json({ success: true, message: 'Webhook received.' });
};
module.exports = { initialize, verify, webhook };