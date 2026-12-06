const express = require('express');
const controller = require('../controllers/admin.controller');
const { authenticate, authorize } = require('../middleware/auth.middleware');
const validate = require('../middleware/validate.middleware');
const {
  listUsersQuerySchema,
  userIdSchema,
  updateUserStatusSchema
} = require('../validators/admin.validator');

const router = express.Router();

// Every admin endpoint requires a valid, non-revoked session and a current
// ADMIN or SUPER_ADMIN role loaded from the database. FINANCE_ADMIN is intentionally excluded.
router.use(authenticate, authorize('ADMIN', 'SUPER_ADMIN'));

router.get('/dashboard', controller.dashboard);
router.get('/users', (req, res, next) => {
  const { error, value } = listUsersQuerySchema.validate(req.query, {
    abortEarly: false,
    stripUnknown: true,
    convert: true
  });
  if (error) {
    return res.status(400).json({
      success: false,
      message: 'Query validation failed.',
      errors: error.details.map((detail) => detail.message)
    });
  }
  req.adminQuery = value;
  return next();
}, controller.listUsers);
const validateUserId = (req, res, next) => {
  const { error } = userIdSchema.validate(req.params, { convert: true });
  if (error) return res.status(400).json({ success: false, message: 'Invalid user ID.' });
  return next();
};

router.get('/users/:userId', validateUserId, controller.getUser);
router.patch('/users/:userId/status', validateUserId, validate(updateUserStatusSchema), controller.updateUserStatus);

module.exports = router;
