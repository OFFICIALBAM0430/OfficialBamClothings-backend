const service = require('../services/merchant-release.service');
const { recordFinancialAudit } = require('../services/financial-audit.service');

const markDelivered = async (req, res, next) => {
  try {
    const order = await service.markOrderDelivered({
      orderId: req.params.orderId,
      adminUserId: req.user.id
    });
    await recordFinancialAudit({ req, action: 'ORDER_MARKED_DELIVERED', entityType: 'ORDER', entityId: order.id, metadata: { status: order.fulfilment_status } });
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
  } catch (error) {
    await recordFinancialAudit({ req, action: 'ORDER_DELIVERY_MARK_FAILED', entityType: 'ORDER', entityId: req.params.orderId, outcome: 'FAILURE', metadata: { reason_code: Number.isInteger(error.statusCode) ? `HTTP_${error.statusCode}` : 'INTERNAL_ERROR' } });
    return next(error);
  }
};

module.exports = { markDelivered };
