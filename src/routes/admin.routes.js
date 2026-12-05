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
// ADMIN or SUPER_ADMIN role loaded from the database.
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
  req.query = value;
  return next();
}, controller.listUsers);
router.get('/users/:userId', validate(userIdSchema), controller.getUser);
router.patch('/users/:userId/status', validate(userIdSchema), validate(updateUserStatusSchema), controller.updateUserStatus);

module.exports = router;
