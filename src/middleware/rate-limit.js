'use strict';

const rateLimit = require('express-rate-limit');
const PostgresRateLimitStore = require('./postgres-rate-limit.store');

const createRateLimiter = ({ windowMs = 15 * 60 * 1000, limit, prefix, message }) => {
  const options = {
    windowMs,
    limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { success: false, message: message || 'Too many requests. Please try again later.' }
  };
  if (process.env.NODE_ENV === 'production') {
    options.store = new PostgresRateLimitStore(prefix);
  }
  return rateLimit(options);
};

module.exports = { createRateLimiter };
