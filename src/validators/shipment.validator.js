const Joi = require('joi');

module.exports = {
  createShipmentSchema: Joi.object({
    tracking_number: Joi.string().trim().min(3).max(180).required(),
    carrier_slug: Joi.string().trim().lowercase().max(100).optional()
  })
};
