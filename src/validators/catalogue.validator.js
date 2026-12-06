const Joi = require('joi');

const idParams = Joi.object({
  id: Joi.number().integer().positive().required()
});

const productParams = Joi.object({
  productId: Joi.number().integer().positive().required()
});

const categorySchema = Joi.object({
  parent_id: Joi.number().integer().positive().allow(null),
  name: Joi.string().trim().min(2).max(100).required(),
  slug: Joi.string().trim().lowercase().pattern(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(120).required(),
  description: Joi.string().allow('', null),
  image_url: Joi.string().uri({ scheme: ['http', 'https'] }).max(500).allow(null),
  display_order: Joi.number().integer().min(0).default(0),
  is_active: Joi.boolean().default(true)
});

// Keep update fields optional without inheriting create-time defaults. In particular,
 // Joi's default(undefined) is invalid and throws during module initialization.
const categoryUpdateSchema = Joi.object({
  parent_id: Joi.number().integer().positive().allow(null),
  name: Joi.string().trim().min(2).max(100),
  slug: Joi.string().trim().lowercase().pattern(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(120),
  description: Joi.string().allow('', null),
  image_url: Joi.string().uri({ scheme: ['http', 'https'] }).max(500).allow(null),
  display_order: Joi.number().integer().min(0),
  is_active: Joi.boolean()
}).min(1);

const productCreateSchema = Joi.object({
  category_id: Joi.number().integer().positive().required(),
  name: Joi.string().trim().min(2).max(200).required(),
  slug: Joi.string().trim().lowercase().pattern(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(220).required(),
  short_description: Joi.string().max(500).allow('', null),
  description: Joi.string().allow('', null),
  collection_type: Joi.string().valid('MEN', 'WOMEN', 'ACCESSORIES').required(),
  brand: Joi.string().trim().max(100).default('OfficialBamClothings'),
  material: Joi.string().max(255).allow('', null),
  care_instructions: Joi.string().allow('', null),
  status: Joi.string().valid('DRAFT', 'ACTIVE', 'ARCHIVED').default('DRAFT'),
  is_featured: Joi.boolean().default(false)
});

const productUpdateSchema = Joi.object({
  category_id: Joi.number().integer().positive(),
  name: Joi.string().trim().min(2).max(200),
  slug: Joi.string().trim().lowercase().pattern(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(220),
  short_description: Joi.string().max(500).allow('', null),
  description: Joi.string().allow('', null),
  collection_type: Joi.string().valid('MEN', 'WOMEN', 'ACCESSORIES'),
  brand: Joi.string().trim().max(100),
  material: Joi.string().max(255).allow('', null),
  care_instructions: Joi.string().allow('', null),
  status: Joi.string().valid('DRAFT', 'ACTIVE', 'ARCHIVED'),
  is_featured: Joi.boolean()
}).min(1);

const variantSchema = Joi.object({
  sku: Joi.string().trim().uppercase().min(2).max(100).required(),
  barcode: Joi.string().trim().max(100).allow('', null),
  size: Joi.string().trim().max(50).allow('', null),
  color: Joi.string().trim().max(80).allow('', null),
  attributes: Joi.object().default({}),
  price_minor: Joi.number().integer().min(0).max(Number.MAX_SAFE_INTEGER).required(),
  compare_at_price_minor: Joi.number().integer().min(0).max(Number.MAX_SAFE_INTEGER).allow(null),
  currency_code: Joi.string().uppercase().length(3).default('NGN'),
  status: Joi.string().valid('ACTIVE', 'INACTIVE').default('ACTIVE')
});

const variantUpdateSchema = Joi.object({
  sku: Joi.string().trim().uppercase().min(2).max(100),
  barcode: Joi.string().trim().max(100).allow('', null),
  size: Joi.string().trim().max(50).allow('', null),
  color: Joi.string().trim().max(80).allow('', null),
  attributes: Joi.object(),
  price_minor: Joi.number().integer().min(0).max(Number.MAX_SAFE_INTEGER),
  compare_at_price_minor: Joi.number().integer().min(0).max(Number.MAX_SAFE_INTEGER).allow(null),
  currency_code: Joi.string().uppercase().length(3),
  status: Joi.string().valid('ACTIVE', 'INACTIVE')
}).min(1);

const imageSchema = Joi.object({
  variant_id: Joi.number().integer().positive().allow(null),
  image_url: Joi.string().uri({ scheme: ['http', 'https'] }).max(500).required(),
  alt_text: Joi.string().max(255).allow('', null),
  display_order: Joi.number().integer().min(0).default(0),
  is_primary: Joi.boolean().default(false)
});

const imageUploadSchema = Joi.object({
  variant_id: Joi.number().integer().positive().allow(null, ''),
  alt_text: Joi.string().max(255).allow('', null),
  display_order: Joi.number().integer().min(0).default(0),
  is_primary: Joi.boolean().default(false)
});

const listQuerySchema = Joi.object({
  page: Joi.number().integer().min(1).default(1),
  limit: Joi.number().integer().min(1).max(100).default(20),
  category: Joi.string().trim().max(120),
  collection_type: Joi.string().valid('MEN', 'WOMEN', 'ACCESSORIES'),
  featured: Joi.boolean(),
  search: Joi.string().trim().max(150).allow(''),
  sort: Joi.string().valid('NEWEST', 'PRICE_ASC', 'PRICE_DESC', 'NAME_ASC').default('NEWEST')
});

module.exports = {
  idParams,
  productParams,
  categorySchema,
  categoryUpdateSchema,
  productCreateSchema,
  productUpdateSchema,
  variantSchema,
  variantUpdateSchema,
  imageSchema,
  imageUploadSchema,
  listQuerySchema
};
