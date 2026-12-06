'use strict';

const Joi = require('joi');
const createCouponSchema = Joi.object({
  code: Joi.string().trim().uppercase().pattern(/^[A-Z0-9_-]{3,40}$/).required(),
  discount_type: Joi.string().valid('PERCENTAGE','FIXED').required(),
  discount_value: Joi.number().integer().min(1).max(Number.MAX_SAFE_INTEGER).required(),
  currency_code: Joi.when('discount_type',{is:'FIXED',then:Joi.string().uppercase().length(3).required(),otherwise:Joi.string().uppercase().length(3).allow(null)}),
  min_subtotal_minor: Joi.number().integer().min(0).max(Number.MAX_SAFE_INTEGER).default(0),
  max_discount_minor: Joi.number().integer().min(1).max(Number.MAX_SAFE_INTEGER).allow(null),
  starts_at: Joi.date().iso().allow(null),
  expires_at: Joi.date().iso().when('starts_at', { is: Joi.date().required(), then: Joi.date().greater(Joi.ref('starts_at')), otherwise: Joi.date() }).allow(null),
  usage_limit: Joi.number().integer().min(1).allow(null),
  per_user_limit: Joi.number().integer().min(1).max(100).default(1),
  is_active: Joi.boolean().default(true)
}).custom((value, helpers) => {
  if(value.discount_type==='PERCENTAGE'&&value.discount_value>100)return helpers.error('any.invalid');
  return value;
}).messages({'any.invalid':'Percentage discounts must be between 1 and 100.'});
const updateCouponSchema = Joi.object({
  is_active: Joi.boolean(),
  expires_at: Joi.date().iso().allow(null),
  usage_limit: Joi.number().integer().min(1).allow(null),
  max_discount_minor: Joi.number().integer().min(1).max(Number.MAX_SAFE_INTEGER).allow(null),
  per_user_limit: Joi.number().integer().min(1).max(100)
}).min(1);
const validateCouponSchema = Joi.object({ code: Joi.string().trim().uppercase().max(40).required() });
module.exports = { createCouponSchema, updateCouponSchema, validateCouponSchema };
