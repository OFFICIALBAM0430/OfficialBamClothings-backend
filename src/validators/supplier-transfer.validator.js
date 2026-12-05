'use strict';

const Joi = require('joi');

const initiateSchema = Joi.object({}).default({});
const finalizeSchema = Joi.object({
  otp: Joi.string().pattern(/^\d{4,10}$/).required()
});

module.exports = { initiateSchema, finalizeSchema };
