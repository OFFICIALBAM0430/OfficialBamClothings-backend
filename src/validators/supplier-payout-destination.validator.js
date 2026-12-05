'use strict';

const Joi = require('joi');

const bankQuerySchema = Joi.object({
  currency: Joi.string().uppercase().valid('NGN').default('NGN')
});

const resolveSchema = Joi.object({
  account_number: Joi.string().pattern(/^\d{10}$/).required(),
  bank_code: Joi.string().pattern(/^[A-Za-z0-9_-]{2,20}$/).required(),
  currency: Joi.string().uppercase().valid('NGN').default('NGN')
});

const registerSchema = resolveSchema.keys({
  confirmed_account_name: Joi.string().trim().min(2).max(180).required()
});

const listSchema = Joi.object({
  status: Joi.string().valid('PENDING_VERIFICATION', 'ACTIVE', 'REVOKED').optional(),
  supplier_id: Joi.number().integer().positive().optional(),
  limit: Joi.number().integer().min(1).max(100).default(25),
  offset: Joi.number().integer().min(0).default(0)
});

const revokeSchema = Joi.object({
  reason: Joi.string().trim().min(3).max(500).required()
});

module.exports = { bankQuerySchema, resolveSchema, registerSchema, listSchema, revokeSchema };
