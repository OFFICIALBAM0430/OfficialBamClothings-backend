const Joi = require('joi');

const id = Joi.number().integer().positive().required();
const optionalText = (max) => Joi.string().trim().max(max).allow('', null);

const supplierSchema = Joi.object({
  name: Joi.string().trim().min(2).max(180).required(),
  contact_person: optionalText(150),
  email: Joi.string().trim().email().max(255).allow('', null),
  phone: optionalText(30),
  country_code: Joi.string().length(2).uppercase().allow('', null),
  country: optionalText(100),
  address: Joi.string().allow('', null),
  notes: Joi.string().allow('', null)
});

const supplierStatusSchema = Joi.object({
  status: Joi.string().valid('ACTIVE', 'SUSPENDED', 'INACTIVE').required()
});

const supplierProductSchema = Joi.object({
  variant_id: id,
  supplier_sku: optionalText(100),
  supplier_cost_minor: Joi.number().integer().min(0).allow(null),
  currency_code: Joi.string().length(3).uppercase().allow(null),
  estimated_lead_time_days: Joi.number().integer().min(0).allow(null)
});

const locationSchema = Joi.object({
  supplier_id: Joi.number().integer().positive().allow(null),
  name: Joi.string().trim().min(2).max(150).required(),
  location_type: Joi.string().valid('OWN_WAREHOUSE', 'SUPPLIER_WAREHOUSE', 'THIRD_PARTY').required(),
  country_code: Joi.string().length(2).uppercase().allow('', null),
  country: optionalText(100),
  state: optionalText(100),
  city: optionalText(100),
  address: Joi.string().allow('', null)
});

const receiveStockSchema = Joi.object({
  variant_id: id,
  location_id: id,
  supplier_id: Joi.number().integer().positive().allow(null),
  quantity: Joi.number().integer().positive().required(),
  notes: Joi.string().allow('', null),
  reference_id: optionalText(100)
});

const adjustStockSchema = Joi.object({
  quantity_change: Joi.number().integer().invalid(0).required(),
  notes: Joi.string().trim().min(3).required(),
  reference_id: optionalText(100)
});

const reserveStockSchema = Joi.object({
  inventory_id: id,
  quantity: Joi.number().integer().positive().required(),
  reference_type: Joi.string().trim().min(2).max(50).required(),
  reference_id: Joi.string().trim().min(1).max(100).required(),
  expires_at: Joi.date().iso().greater('now').allow(null)
});

module.exports = {
  supplierSchema,
  supplierStatusSchema,
  supplierProductSchema,
  locationSchema,
  receiveStockSchema,
  adjustStockSchema,
  reserveStockSchema
};
