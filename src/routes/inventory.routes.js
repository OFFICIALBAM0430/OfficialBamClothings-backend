const express = require('express');
const controller = require('../controllers/inventory.controller');
const { authenticate, authorize } = require('../middleware/auth.middleware');
const validate = require('../middleware/validate.middleware');
const {
  receiveStockSchema,
  adjustStockSchema,
  reserveStockSchema
} = require('../validators/inventory.validator');

const router = express.Router();
router.use(authenticate, authorize('ADMIN', 'SUPER_ADMIN'));

router.get('/', controller.listInventory);
router.get('/locations', controller.listLocations);
router.post('/receive', validate(receiveStockSchema), controller.receiveStock);
router.patch('/:inventoryId/adjust', validate(adjustStockSchema), controller.adjustStock);
router.post('/reservations', validate(reserveStockSchema), controller.reserveStock);
router.post('/reservations/:reservationId/release', controller.releaseReservation);
router.post('/reservations/:reservationId/fulfill', controller.fulfillReservation);

module.exports = router;
