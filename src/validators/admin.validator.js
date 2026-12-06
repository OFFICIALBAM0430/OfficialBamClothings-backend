const Joi = require('joi');

const listUsersQuerySchema = Joi.object({
  page: Joi.number().integer().min(1).default(1),
  limit: Joi.number().integer().min(1).max(100).default(20),
  status: Joi.string().valid('ACTIVE', 'SUSPENDED', 'PENDING_VERIFICATION'),
  role: Joi.string().trim().valid('CUSTOMER', 'ADMIN', 'FINANCE_ADMIN', 'SUPER_ADMIN'),
  search: Joi.string().trim().max(150).allow('')
});

const userIdSchema = Joi.object({
  userId: Joi.number().integer().positive().required()
});

const updateUserStatusSchema = Joi.object({
  status: Joi.string().valid('ACTIVE', 'SUSPENDED').required()
});

module.exports = { listUsersQuerySchema, userIdSchema, updateUserStatusSchema };
