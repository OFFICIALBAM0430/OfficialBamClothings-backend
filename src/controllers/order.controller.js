const service = require('../services/order.service');
const createOrder = async (req, res, next) => {
  try {
    const result = await service.createOrder({
      userId: req.user.id,
      shippingQuoteId: req.body.shipping_quote_id,
      billingAddressId: req.body.billing_address_id || null,
      couponCode: req.body.coupon_code || null,
      idempotencyKey: req.get('Idempotency-Key')
    });
    return res.status(result.alreadyCreated ? 200 : 201).json({
      success: true,
      message: result.alreadyCreated ? 'Existing order returned for this idempotency key.' : 'Order created and stock reserved. Payment has not yet been initiated.',
      data: result.order
    });
  } catch (error) { return next(error); }
};

const listCustomerOrders = async (req, res, next) => {
  try {
    const result = await service.listCustomerOrders({
      userId: req.user.id,
      page: req.query.page,
      limit: req.query.limit
    });
    return res.status(200).json({ success: true, data: result.orders, pagination: result.pagination });
  } catch (error) { return next(error); }
};

const getCustomerOrder = async (req, res, next) => {
  try {
    const order = await service.getCustomerOrder({
      userId: req.user.id,
      orderId: req.params.orderId
    });
    return res.status(200).json({ success: true, data: order });
  } catch (error) { return next(error); }
};


const listAdminOrders = async (req, res, next) => {
  try {
    const result = await service.listAdminOrders({
      page: req.query.page,
      limit: req.query.limit,
      status: req.query.status,
      paymentStatus: req.query.payment_status
    });
    return res.status(200).json({ success: true, data: result.orders, pagination: result.pagination });
  } catch (error) { return next(error); }
};

const getAdminOrder = async (req, res, next) => {
  try {
    const order = await service.getAdminOrder({ orderId: req.params.orderId });
    return res.status(200).json({ success: true, data: order });
  } catch (error) { return next(error); }
};


const markOrderProcessing = async (req, res, next) => {
  try {
    const order = await service.markOrderProcessing({ orderId: req.params.orderId, adminUserId: req.user.id });
    return res.status(200).json({ success: true, message: 'Order marked as processing.', data: order });
  } catch (error) { return next(error); }
};

module.exports = { createOrder, listCustomerOrders, getCustomerOrder, listAdminOrders, getAdminOrder, markOrderProcessing };