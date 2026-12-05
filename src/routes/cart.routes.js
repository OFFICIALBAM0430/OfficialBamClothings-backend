const express = require('express');
const controller = require('../controllers/cart.controller');
const { authenticate } = require('../middleware/auth.middleware');
const validate = require('../middleware/validate.middleware');
const schemas = require('../validators/cart.validator');

const router = express.Router();
router.use(authenticate);
router.get('/', controller.getCart);
router.post('/items', validate(schemas.addCartItemSchema), controller.addItem);
router.patch('/items/:itemId', (req, res, next) => {
  const { error, value } = schemas.cartItemParamsSchema.validate(req.params, { convert: true });
  if (error) return res.status(400).json({ success: false, message: 'Invalid cart item ID.' });
  req.validatedParams = value;
  return next();
}, validate(schemas.updateCartItemSchema), controller.updateItem);
router.delete('/items/:itemId', (req, res, next) => {
  const { error, value } = schemas.cartItemParamsSchema.validate(req.params, { convert: true });
  if (error) return res.status(400).json({ success: false, message: 'Invalid cart item ID.' });
  req.validatedParams = value;
  return next();
}, controller.removeItem);
router.delete('/', controller.clearCart);
router.post('/checkout-preview', validate(schemas.checkoutPreviewSchema), controller.previewCheckout);
module.exports = router;
