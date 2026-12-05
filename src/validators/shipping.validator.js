const Joi = require('joi');
const zoneSchema = Joi.object({
  name: Joi.string().trim().min(2).max(120).required(),
  country_codes: Joi.array().items(Joi.string().length(2).uppercase()).min(1).unique().required()
});
const rateSchema = Joi.object({
  name: Joi.string().trim().min(2).max(120).required(),
  service_code: Joi.string().trim().uppercase().min(2).max(50).required(),
  currency_code: Joi.string().length(3).uppercase().required(),
  flat_rate_minor: Joi.number().integer().min(0).max(Number.MAX_SAFE_INTEGER).required(),
  free_shipping_threshold_minor: Joi.number().integer().min(0).max(Number.MAX_SAFE_INTEGER).allow(null),
  min_delivery_days: Joi.number().integer().min(1).max(365).required(),
  max_delivery_days: Joi.number().integer().min(Joi.ref('min_delivery_days')).max(365).required()
});
const zoneUpdateSchema = Joi.object({ name: Joi.string().trim().min(2).max(120), is_active: Joi.boolean() }).min(1);
const rateUpdateSchema = Joi.object({
  name: Joi.string().trim().min(2).max(120),
  service_code: Joi.string().trim().uppercase().min(2).max(50),
  currency_code: Joi.string().length(3).uppercase(),
  flat_rate_minor: Joi.number().integer().min(0).max(Number.MAX_SAFE_INTEGER),
  free_shipping_threshold_minor: Joi.number().integer().min(0).max(Number.MAX_SAFE_INTEGER).allow(null),
  min_delivery_days: Joi.number().integer().min(1).max(365),
  max_delivery_days: Joi.number().integer().min(1).max(365),
  is_active: Joi.boolean()
}).min(1);
const quoteSchema = Joi.object({
  shipping_address_id: Joi.number().integer().positive().required()
});
const idParamsSchema = Joi.object({ zoneId: Joi.number().integer().positive(), rateId: Joi.number().integer().positive() });
module.exports = { zoneSchema, zoneUpdateSchema, rateSchema, rateUpdateSchema, quoteSchema, idParamsSchema };