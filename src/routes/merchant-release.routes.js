const express = require('express');
const controller = require('../controllers/merchant-release.controller');
const { authenticate, authorize } = require('../middleware/auth.middleware');

const router = express.Router();
router.post('/admin/orders/:orderId/delivered', authenticate, authorize('ADMIN', 'SUPER_ADMIN'), controller.markDelivered);

module.exports = router;
