const express = require('express');
const controller = require('../controllers/refund.controller');
const { authenticate, authorize } = require('../middleware/auth.middleware');
const validate = require('../middleware/validate.middleware');
const { requireRecentAdminMfa } = require('../middleware/require-admin-mfa.middleware');
const schemas = require('../validators/refund.validator');

const router = express.Router();
const adminOnly = [authenticate, authorize('FINANCE_ADMIN', 'SUPER_ADMIN'), requireRecentAdminMfa];

const validateParams = (schema) => (req, res, next) => {
  const { error, value } = schema.validate(req.params, { abortEarly: false, convert: true });
  if (error) return res.status(400).json({ success: false, message: 'Invalid resource ID.' });
  req.validatedParams = value;
  return next();
};

const validateAdminQuery = (req, res, next) => {
  const { error, value } = schemas.adminListQuery.validate(req.query, {
    abortEarly: false, convert: true, stripUnknown: true
  });
  if (error) return res.status(400).json({
    success: false,
    message: 'Invalid pagination query.',
    errors: error.details.map((item) => item.message)
  });
  req.adminQuery = value;
  return next();
};

router.get('/orders/:orderId', authenticate, validateParams(schemas.orderParams), controller.listOrderRefunds);
router.post('/admin/orders/:orderId/refunds', ...adminOnly, validateParams(schemas.orderParams), validate(schemas.requestSchema), controller.requestRefund);
router.get('/admin/refunds/exceptions', ...adminOnly, validateAdminQuery, controller.listAdminExceptions);
router.get('/admin/refunds/:refundId/reconciliation-events', ...adminOnly, validateParams(schemas.refundParams), validateAdminQuery, controller.listReconciliationEvents);
router.post('/admin/refunds/:refundId/retry-with-customer-details', ...adminOnly, validateParams(schemas.refundParams), validate(schemas.retryCustomerDetailsSchema), controller.retryWithCustomerDetails);
router.post('/admin/refunds/:refundId/reconcile', ...adminOnly, validateParams(schemas.refundParams), controller.reconcile);

module.exports = router;
