const express = require('express');
const controller = require('../controllers/order.controller');
const { authenticate } = require('../middleware/auth.middleware');
const validate = require('../middleware/validate.middleware');
const schema = require('../validators/order.validator');
const router = express.Router();
router.post('/', authenticate, validate(schema), controller.createOrder);
module.exports = router;