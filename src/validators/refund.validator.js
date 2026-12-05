const Joi = require('joi');
module.exports = {
  requestSchema: Joi.object({
    amount_minor: Joi.number().integer().positive().max(Number.MAX_SAFE_INTEGER).required(),
    reason: Joi.string().trim().min(5).max(500).required()
  }),
  orderParams: Joi.object({ orderId: Joi.number().integer().positive().required() }),
  refundParams: Joi.object({ refundId: Joi.number().integer().positive().required() })
};