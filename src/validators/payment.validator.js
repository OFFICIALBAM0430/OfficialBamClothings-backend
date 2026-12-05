const Joi = require('joi');
module.exports = {
  initializeSchema: Joi.object({ order_id: Joi.number().integer().positive().required() })
};