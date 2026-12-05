const Joi = require('joi');

const addCartItemSchema = Joi.object({
  variant_id: Joi.number().integer().positive().required(),
  quantity: Joi.number().integer().min(1).max(50).required()
});

const updateCartItemSchema = Joi.object({
  quantity: Joi.number().integer().min(1).max(50).required()
});

const cartItemParamsSchema = Joi.object({
  itemId: Joi.number().integer().positive().required()
});

const checkoutPreviewSchema = Joi.object({
  shipping_address_id: Joi.number().integer().positive().required(),
  billing_address_id: Joi.number().integer().positive().allow(null)
});

module.exports = {
  addCartItemSchema,
  updateCartItemSchema,
  cartItemParamsSchema,
  checkoutPreviewSchema
};
