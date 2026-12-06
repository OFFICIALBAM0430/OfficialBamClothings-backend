'use strict';

const Joi = require('joi');

const addressFields = {
  address_type: Joi.string().valid('SHIPPING', 'BILLING', 'BOTH'),
  recipient_name: Joi.string().trim().min(2).max(150),
  phone: Joi.string().trim().min(7).max(30),
  country_code: Joi.string().trim().length(2).uppercase(),
  country: Joi.string().trim().min(2).max(100),
  state: Joi.string().trim().min(2).max(100),
  city: Joi.string().trim().min(2).max(100),
  postal_code: Joi.string().trim().max(20).allow('', null),
  address_line_1: Joi.string().trim().min(3).max(255),
  address_line_2: Joi.string().trim().max(255).allow('', null),
  delivery_instructions: Joi.string().trim().max(1000).allow('', null),
  is_default: Joi.boolean()
};

const createAddressSchema = Joi.object({
  ...addressFields,
  address_type: addressFields.address_type.default('SHIPPING'),
  recipient_name: addressFields.recipient_name.required(),
  phone: addressFields.phone.required(),
  country_code: addressFields.country_code.required(),
  country: addressFields.country.required(),
  state: addressFields.state.required(),
  city: addressFields.city.required(),
  address_line_1: addressFields.address_line_1.required()
});

const updateAddressSchema = Joi.object(addressFields).min(1);
const addressIdSchema = Joi.object({
  addressId: Joi.number().integer().positive().required()
});

module.exports = { createAddressSchema, updateAddressSchema, addressIdSchema };
