const Joi = require('joi');
module.exports = Joi.object({
  shipping_quote_id: Joi.string().uuid().required(),
  billing_address_id: Joi.number().integer().positive().allow(null),
  coupon_code: Joi.string().trim().uppercase().max(40).allow('', null)
});