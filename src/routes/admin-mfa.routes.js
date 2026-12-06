'use strict';

const express = require('express');
const controller = require('../controllers/admin-mfa.controller');
const { authenticate, authorize } = require('../middleware/auth.middleware');
const { createRateLimiter } = require('../middleware/rate-limit');
const validate = require('../middleware/validate.middleware');
const Joi = require('joi');

const router = express.Router();
const financeOnly = [authenticate, authorize('FINANCE_ADMIN', 'SUPER_ADMIN')];
const limiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  prefix: 'admin-mfa',
  message: 'Too many MFA attempts. Try again later.'
});
const codeSchema = validate(Joi.object({ code: Joi.string().pattern(/^\d{6}$/).required() }));

router.get('/status', ...financeOnly, controller.status);
router.post('/enroll', ...financeOnly, limiter, validate(Joi.object({ current_password: Joi.string().min(1).max(128).required() })), controller.begin);
router.post('/confirm-enrollment', ...financeOnly, limiter, codeSchema, controller.confirm);
router.post('/challenge', ...financeOnly, limiter, codeSchema, controller.challenge);

module.exports = router;
