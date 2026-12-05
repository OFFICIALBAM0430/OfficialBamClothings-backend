const express = require('express');
const controller = require('../controllers/shipment.controller');
const { authenticate, authorize } = require('../middleware/auth.middleware');
const validate = require('../middleware/validate.middleware');
const schemas = require('../validators/shipment.validator');

const router = express.Router();
router.post('/admin/orders/:orderId/shipments', authenticate, authorize('ADMIN', 'SUPER_ADMIN'), validate(schemas.createShipmentSchema), controller.createShipment);
router.get('/orders/:orderId/tracking', authenticate, controller.getOrderTracking);

module.exports = router;
