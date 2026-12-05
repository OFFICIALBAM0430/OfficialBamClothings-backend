const express = require('express');
const controller = require('../controllers/refund.controller');
const { authenticate, authorize } = require('../middleware/auth.middleware');
const validate = require('../middleware/validate.middleware');
const schemas = require('../validators/refund.validator');
const router = express.Router();
const adminOnly = [authenticate, authorize('ADMIN', 'SUPER_ADMIN')];
const validateParams = (schema) => (req, res, next) => {
  const { error, value } = schema.validate(req.params, { abortEarly: false, convert: true });
  if (error) return res.status(400).json({ success: false, message: 'Invalid resource ID.' });
  req.validatedParams = value;
  return next();
};
router.get('/orders/:orderId', authenticate, validateParams(schemas.orderParams), controller.listOrderRefunds);
router.post('/admin/orders/:orderId/refunds', ...adminOnly, validateParams(schemas.orderParams), validate(schemas.requestSchema), controller.requestRefund);
router.post('/admin/refunds/:refundId/reconcile', ...adminOnly, validateParams(schemas.refundParams), controller.reconcile);
module.exports = router;