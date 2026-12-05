const express = require('express');
const controller = require('../controllers/shipping.controller');
const { authenticate, authorize } = require('../middleware/auth.middleware');
const validate = require('../middleware/validate.middleware');
const schemas = require('../validators/shipping.validator');
const router = express.Router();

router.post('/quotes', authenticate, validate(schemas.quoteSchema), controller.quoteCart);
router.get('/zones', authenticate, authorize('ADMIN', 'SUPER_ADMIN'), controller.listZones);
router.post('/zones', authenticate, authorize('ADMIN', 'SUPER_ADMIN'), validate(schemas.zoneSchema), controller.createZone);
router.patch('/zones/:zoneId', authenticate, authorize('ADMIN', 'SUPER_ADMIN'), (req, res, next) => {
  const { error, value } = schemas.idParamsSchema.validate(req.params, { convert: true });
  if (error) return res.status(400).json({ success: false, message: 'Invalid shipping zone ID.' });
  req.params = { ...req.params, ...value };
  return next();
}, validate(require('joi').object({ name: require('joi').string().trim().min(2).max(120), is_active: require('joi').boolean() }).min(1)), controller.updateZone);
router.post('/zones/:zoneId/rates', authenticate, authorize('ADMIN', 'SUPER_ADMIN'), (req, res, next) => {
  const { error, value } = schemas.idParamsSchema.validate(req.params, { convert: true });
  if (error) return res.status(400).json({ success: false, message: 'Invalid shipping zone ID.' });
  req.params = { ...req.params, ...value };
  return next();
}, validate(schemas.rateSchema), controller.createRate);
router.patch('/rates/:rateId', authenticate, authorize('ADMIN', 'SUPER_ADMIN'), (req, res, next) => {
  const { error, value } = schemas.idParamsSchema.validate(req.params, { convert: true });
  if (error) return res.status(400).json({ success: false, message: 'Invalid shipping rate ID.' });
  req.params = { ...req.params, ...value };
  return next();
}, validate(schemas.rateSchema.fork(['name','service_code','currency_code','flat_rate_minor','min_delivery_days','max_delivery_days'], (schema) => schema.optional()).min(1), controller.updateRate);
module.exports = router;