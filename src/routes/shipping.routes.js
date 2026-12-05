const express = require('express');
const controller = require('../controllers/shipping.controller');
const { authenticate, authorize } = require('../middleware/auth.middleware');
const validate = require('../middleware/validate.middleware');
const schemas = require('../validators/shipping.validator');
const router = express.Router();

router.post('/quotes', authenticate, validate(schemas.quoteSchema), controller.quoteCart);
router.get('/zones', authenticate, authorize('ADMIN', 'SUPER_ADMIN'), controller.listZones);
router.post('/zones', authenticate, authorize('ADMIN', 'SUPER_ADMIN'), validate(schemas.zoneSchema), controller.createZone);
const validateParam = (key) => (req, res, next) => {
  const { error, value } = require('joi').number().integer().positive().validate(req.params[key], { convert: true });
  if (error) return res.status(400).json({ success: false, message: `Invalid ${key}.` });
  req.validatedParams = { ...(req.validatedParams || {}), [key]: value };
  return next();
};
router.patch('/zones/:zoneId', authenticate, authorize('ADMIN', 'SUPER_ADMIN'), validateParam('zoneId'), validate(schemas.zoneUpdateSchema), controller.updateZone);
router.post('/zones/:zoneId/rates', authenticate, authorize('ADMIN', 'SUPER_ADMIN'), validateParam('zoneId'), validate(schemas.rateSchema), controller.createRate);
router.patch('/rates/:rateId', authenticate, authorize('ADMIN', 'SUPER_ADMIN'), validateParam('rateId'), validate(schemas.rateUpdateSchema), controller.updateRate);
module.exports = router;