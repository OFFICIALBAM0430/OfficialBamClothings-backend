const service = require('../services/merchant-release.service');

const markDelivered = async (req, res, next) => {
  try {
    const order = await service.markOrderDelivered({
      orderId: req.params.orderId,
      adminUserId: req.user.id
    });
    return res.status(200).json({
      success: true,
      message: 'Order marked as delivered. Its 2-day (48-hour) return window has started.',
      data: {
        order_id: order.id,
        order_status: order.order_status,
        fulfilment_status: order.fulfilment_status,
        delivered_at: order.delivered_at,
        return_window_ends_at: order.return_window_ends_at
      }
    });
  } catch (error) { return next(error); }
};

module.exports = { markDelivered };
