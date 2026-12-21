'use strict';

const express = require('express');
const Joi = require('joi');
const controller = require('../controllers/ai-assistant.controller');
const { createRateLimiter } = require('../middleware/rate-limit');

const router = express.Router();
const chatLimiter = createRateLimiter({
  windowMs: 10 * 60 * 1000,
  limit: 12,
  prefix: 'public-ai-assistant-chat',
  message: 'You have sent several messages. Please wait a few minutes before chatting again.'
});
const messageSchema = Joi.object({
  role: Joi.string().valid('user', 'assistant').required(),
  content: Joi.string().trim().min(1).max(1200).required()
});

router.post('/chat', chatLimiter, (req, res, next) => {
  const { error, value } = Joi.object({
    messages: Joi.array().items(messageSchema).min(1).max(10).required()
  }).validate(req.body, { abortEarly: false, stripUnknown: true });
  if (error) {
    return res.status(400).json({
      success: false,
      message: 'Please send a valid chat message with no more than 10 recent messages.'
    });
  }
  req.body = value;
  return next();
}, controller.chat);

module.exports = router;
