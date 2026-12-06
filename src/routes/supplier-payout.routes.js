'use strict';

const express = require('express');
const controller = require('../controllers/supplier-payout.controller');
const destinationController = require('../controllers/supplier-payout-destination.controller');
const transferController = require('../controllers/supplier-transfer.controller');
const { authenticate, authorize } = require('../middleware/auth.middleware');
const validate = require('../middleware/validate.middleware');
const { requireRecentAdminMfa } = require('../middleware/require-admin-mfa.middleware');
const {
  createRequestSchema,
  approvalSchema,
  rejectionSchema,
  listQuerySchema
} = require('../validators/supplier-payout.validator');
const {
  bankQuerySchema,
  resolveSchema,
  registerSchema,
  listSchema,
  revokeSchema
} = require('../validators/supplier-payout-destination.validator');
const { initiateSchema, finalizeSchema } = require('../validators/supplier-transfer.validator');

const router = express.Router();
router.use(authenticate, authorize('FINANCE_ADMIN', 'SUPER_ADMIN'), requireRecentAdminMfa);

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

const validateQuery = (schema, property) => (req, res, next) => {
  const { error, value } = schema.validate(req.query, {
    abortEarly: false,
    stripUnknown: true,
    convert: true
  });
  if (error) return res.status(400).json({
    success: false,
    message: 'Query validation failed.',
    errors: error.details.map((detail) => detail.message)
  });
  req[property] = value;
  return next();
};

router.get('/admin/banks', validateQuery(bankQuerySchema, 'destinationQuery'), destinationController.banks);
router.get('/admin/bank-destinations', validateQuery(listSchema, 'destinationQuery'), destinationController.list);
router.post('/admin/suppliers/:supplierId/bank-account/resolve', validate(resolveSchema), destinationController.resolve);
router.post('/admin/suppliers/:supplierId/bank-account/recipients', validate(registerSchema), destinationController.register);
router.post('/admin/bank-destinations/:destinationId/verify', destinationController.verify);
router.post('/admin/bank-destinations/:destinationId/revoke', validate(revokeSchema), destinationController.revoke);

router.post('/admin/orders/:orderId/requests', validate(createRequestSchema), controller.createRequest);
router.post('/admin/:payoutId/transfer', validate(initiateSchema), transferController.initiate);
router.post('/admin/:payoutId/finalize-transfer', validate(finalizeSchema), transferController.finalize);
router.post('/admin/:payoutId/reconcile-transfer', transferController.reconcile);

router.post('/admin/:payoutId/approve', validate(approvalSchema), controller.approve);
router.post('/admin/:payoutId/reject', validate(rejectionSchema), controller.reject);

module.exports = router;
