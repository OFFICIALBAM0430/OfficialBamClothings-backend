'use strict';

const Joi = require('joi');

const createRequestSchema = Joi.object({
  supplier_id: Joi.number().integer().positive().required()
});

const approvalSchema = Joi.object({
  approval_note: Joi.string().trim().max(1000).allow('', null)
});

const rejectionSchema = Joi.object({
  rejection_reason: Joi.string().trim().min(3).max(1000).required()
});

const listQuerySchema = Joi.object({
  status: Joi.string().valid('PENDING_APPROVAL', 'APPROVED_AWAITING_TRANSFER', 'REJECTED', 'CANCELLED_REFUND', 'TRANSFER_INITIATING', 'TRANSFER_UNKNOWN', 'TRANSFER_PENDING', 'TRANSFER_OTP_REQUIRED', 'TRANSFER_FAILED', 'TRANSFER_REVERSED', 'PAID').optional(),
  limit: Joi.number().integer().min(1).max(100).default(25),
  offset: Joi.number().integer().min(0).default(0)
});

module.exports = { createRequestSchema, approvalSchema, rejectionSchema, listQuerySchema };
