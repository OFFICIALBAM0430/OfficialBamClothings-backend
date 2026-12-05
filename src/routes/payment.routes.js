const express = require('express');
const controller = require('../controllers/payment.controller');
const { authenticate } = require('../middleware/auth.middleware');
const validate = require('../middleware/validate.middleware');
const schemas = require('../validators/payment.validator');
const router = express.Router();
router.post('/initialize', authenticate, validate(schemas.initializeSchema), controller.initialize);
router.get('/:reference/verify', authenticate, controller.verify);
module.exports = router;