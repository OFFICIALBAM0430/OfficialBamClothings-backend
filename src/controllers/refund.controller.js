const service = require('../services/refund.service');
const requestRefund = async (req, res, next) => {
  try {
    const refund = await service.requestRefund({
      orderId: req.validatedParams.orderId,
      amountMinor: req.body.amount_minor,
      reason: req.body.reason,
      adminUserId: req.user.id
    });
    return res.status(202).json({
      success: true,
      message: 'Refund request submitted to Paystack. The refund is not complete until Paystack confirms it as processed.',
      data: refund
    });
  } catch (error) { return next(error); }
};
const listOrderRefunds = async (req, res, next) => {
  try {
    const refunds = await service.listOrderRefunds({
      orderId: req.validatedParams.orderId,
      userId: req.user.id,
      isAdmin: ['ADMIN', 'SUPER_ADMIN'].includes(req.user.role)
    });
    return res.status(200).json({ success: true, data: refunds });
  } catch (error) { return next(error); }
};
const reconcile = async (req, res, next) => {
  try {
    const result = await service.reconcileRefund({ refundId: req.validatedParams.refundId });
    return res.status(200).json({ success: true, data: result });
  } catch (error) { return next(error); }
};
module.exports = { requestRefund, listOrderRefunds, reconcile };