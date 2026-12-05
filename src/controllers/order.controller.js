const service = require('../services/order.service');
const createOrder = async (req, res, next) => {
  try {
    const result = await service.createOrder({
      userId: req.user.id,
      shippingQuoteId: req.body.shipping_quote_id,
      billingAddressId: req.body.billing_address_id || null,
      idempotencyKey: req.get('Idempotency-Key')
    });
    return res.status(result.alreadyCreated ? 200 : 201).json({
      success: true,
      message: result.alreadyCreated ? 'Existing order returned for this idempotency key.' : 'Order created and stock reserved. Payment has not yet been initiated.',
      data: result.order
    });
  } catch (error) { return next(error); }
};
module.exports = { createOrder };