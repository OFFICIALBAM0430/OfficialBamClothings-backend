const Joi = require('joi');

const registerSchema = Joi.object({
  first_name: Joi.string().trim().min(2).max(100).required(),
  last_name: Joi.string().trim().min(2).max(100).required(),
  email: Joi.string().trim().lowercase().email().max(255).required(),
  phone: Joi.string().trim().max(30).allow('', null),
  password: Joi.string().min(10).max(128).required()
});

const loginSchema = Joi.object({
  email: Joi.string().trim().lowercase().email().required(),
  password: Joi.string().min(1).max(128).required()
});

const googleSignInSchema = Joi.object({
  id_token: Joi.string().min(100).max(5000).required()
});

const verifyEmailSchema = Joi.object({
  token: Joi.string().length(64).hex().required()
});

const resendVerificationSchema = Joi.object({
  email: Joi.string().trim().lowercase().email().required()
});

const refreshTokenSchema = Joi.object({
  refresh_token: Joi.string().min(20).required()
});


const requestPasswordResetSchema = Joi.object({
  email: Joi.string().trim().lowercase().email().required()
});
const resetPasswordSchema = Joi.object({
  token: Joi.string().length(64).hex().required(),
  password: Joi.string().min(10).max(128).required()
});
const changePasswordSchema = Joi.object({
  current_password: Joi.string().min(1).max(128).required(),
  new_password: Joi.string().min(10).max(128).required()
});
const updateProfileSchema = Joi.object({
  first_name: Joi.string().trim().min(2).max(100),
  last_name: Joi.string().trim().min(2).max(100),
  phone: Joi.string().trim().max(30).allow('', null)
}).min(1);

module.exports = {
  registerSchema, loginSchema, googleSignInSchema, verifyEmailSchema,
  resendVerificationSchema, refreshTokenSchema, requestPasswordResetSchema,
  resetPasswordSchema, changePasswordSchema, updateProfileSchema
};