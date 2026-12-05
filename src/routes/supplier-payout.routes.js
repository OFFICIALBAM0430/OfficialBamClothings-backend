'use strict';

const express = require('express');
const controller = require('../controllers/supplier-payout.controller');
const { authenticate, authorize } = require('../middleware/auth.middleware');
const validate = require('../middleware/validate.middleware');
const {
  createRequestSchema,
  approvalSchema,
  rejectionSchema,
  listQuerySchema
} = require('../validators/supplier-payout.validator');

const router = express.Router();
router.use(authenticate, authorize('ADMIN', 'SUPER_ADMIN'));

router.get('/admin', (req, res, next) => {
  const { error, value } = listQuerySchema.validate(req.query, {
    abortEarly: false,
    stripUnknown: true,
    convert: true
  });
  if (error) return res.status(400).json({
    success: false,
    message: 'Query validation failed.',
    errors: error.details.map((detail) => detail.message)
  });
  req.supplierPayoutQuery = value;
  return next();
}, controller.list);

router.post('/admin/orders/:orderId/requests', validate(createRequestSchema), controller.createRequest);
router.post('/admin/:payoutId/approve', validate(approvalSchema), controller.approve);
router.post('/admin/:payoutId/reject', validate(rejectionSchema), controller.reject);

module.exports = router;
