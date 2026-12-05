const Joi = require('joi');

module.exports = {
  requestSchema: Joi.object({
    amount_minor: Joi.number().integer().positive().max(Number.MAX_SAFE_INTEGER).required(),
    reason: Joi.string().trim().min(5).max(500).required()
  }),
  orderParams: Joi.object({ orderId: Joi.number().integer().positive().required() }),
  refundParams: Joi.object({ refundId: Joi.number().integer().positive().required() }),
  adminListQuery: Joi.object({
    limit: Joi.number().integer().min(1).max(100).default(25),
    offset: Joi.number().integer().min(0).default(0)
  })
};
