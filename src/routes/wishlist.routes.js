'use strict';

const express = require('express');
const Joi = require('joi');
const { authenticate } = require('../middleware/auth.middleware');
const controller = require('../controllers/wishlist.controller');

const router = express.Router();
const validateProductId = (req, res, next) => {
  const { error, value } = Joi.number().integer().positive().validate(req.params.productId, { convert: true });
  if (error) return res.status(400).json({ success: false, message: 'Invalid product ID.' });
  req.validatedParams = { productId: value };
  return next();
};
router.use(authenticate);
router.get('/', controller.list);
router.post('/products/:productId', validateProductId, controller.add);
router.delete('/products/:productId', validateProductId, controller.remove);
module.exports = router;
