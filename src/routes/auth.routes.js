const express = require('express');
const { createRateLimiter } = require('../middleware/rate-limit');
const controller = require('../controllers/auth.controller');
const validate = require('../middleware/validate.middleware');
const { authenticate } = require('../middleware/auth.middleware');
const {
  registerSchema,
  loginSchema,
  verifyEmailSchema,
  resendVerificationSchema,
  refreshTokenSchema,
  googleSignInSchema,
  requestPasswordResetSchema,
  resetPasswordSchema,
  changePasswordSchema,
  updateProfileSchema
} = require('../validators/auth.validator');

const router = express.Router();
const createLimiter = (limit, prefix) => createRateLimiter({
  windowMs: 15 * 60 * 1000,
  limit,
  prefix,
  message: 'Too many authentication requests. Please try again later.'
});
const loginLimiter = createLimiter(10, 'auth-login');
const verificationLimiter = createLimiter(5, 'auth-verification');
const refreshLimiter = createLimiter(30, 'auth-refresh');
const googleLimiter = createLimiter(10, 'auth-google');
const passwordResetLimiter = createLimiter(5, 'auth-password-reset');

router.post('/register', loginLimiter, validate(registerSchema), controller.register);
router.post('/verify-email', verificationLimiter, validate(verifyEmailSchema), controller.verifyEmail);
router.post('/resend-verification', verificationLimiter, validate(resendVerificationSchema), controller.resendVerification);
router.post('/login', loginLimiter, validate(loginSchema), controller.login);
router.post('/google', googleLimiter, validate(googleSignInSchema), controller.googleSignIn);
router.post('/password/forgot', passwordResetLimiter, validate(requestPasswordResetSchema), controller.requestPasswordReset);
router.post('/password/reset', passwordResetLimiter, validate(resetPasswordSchema), controller.resetPassword);
router.patch('/password', authenticate, passwordResetLimiter, validate(changePasswordSchema), controller.changePassword);
router.patch('/profile', authenticate, validate(updateProfileSchema), controller.updateProfile);
router.post('/refresh', refreshLimiter, validate(refreshTokenSchema), controller.refresh);
router.post('/logout', authenticate, controller.logout);
router.post('/logout-all', authenticate, controller.logoutAll);

module.exports = router;