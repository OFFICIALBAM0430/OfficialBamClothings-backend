const express = require('express');
const rateLimit = require('express-rate-limit');
const controller = require('../controllers/auth.controller');
const validate = require('../middleware/validate.middleware');
const { authenticate } = require('../middleware/auth.middleware');
const {
  registerSchema,
  loginSchema,
  verifyEmailSchema,
  resendVerificationSchema,
  refreshTokenSchema,
  googleSignInSchema
} = require('../validators/auth.validator');

const router = express.Router();
const createLimiter = (limit) => rateLimit({
  windowMs: 15 * 60 * 1000,
  limit,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { success: false, message: 'Too many authentication requests. Please try again later.' }
});
const loginLimiter = createLimiter(10);
const verificationLimiter = createLimiter(5);
const refreshLimiter = createLimiter(30);
const googleLimiter = createLimiter(10);

router.post('/register', loginLimiter, validate(registerSchema), controller.register);
router.post('/verify-email', verificationLimiter, validate(verifyEmailSchema), controller.verifyEmail);
router.post('/resend-verification', verificationLimiter, validate(resendVerificationSchema), controller.resendVerification);
router.post('/login', loginLimiter, validate(loginSchema), controller.login);
router.post('/google', googleLimiter, validate(googleSignInSchema), controller.googleSignIn);
router.post('/refresh', refreshLimiter, validate(refreshTokenSchema), controller.refresh);
router.post('/logout', authenticate, controller.logout);
router.post('/logout-all', authenticate, controller.logoutAll);

module.exports = router;