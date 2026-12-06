'use strict';

const express = require('express');
const controller = require('../controllers/address.controller');
const { authenticate } = require('../middleware/auth.middleware');
const validate = require('../middleware/validate.middleware');
const schemas = require('../validators/address.validator');

const router = express.Router();
const validateAddressId = (req, res, next) => {
  const { error, value } = schemas.addressIdSchema.validate(req.params, { convert: true });
  if (error) return res.status(400).json({ success: false, message: 'Invalid address ID.' });
  req.validatedParams = value;
  return next();
};

router.use(authenticate);
router.get('/', controller.list);
router.post('/', validate(schemas.createAddressSchema), controller.create);
router.patch('/:addressId', validateAddressId, validate(schemas.updateAddressSchema), controller.update);
router.delete('/:addressId', validateAddressId, controller.remove);

module.exports = router;
