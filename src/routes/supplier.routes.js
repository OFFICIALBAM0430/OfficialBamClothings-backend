const express = require('express');
const controller = require('../controllers/supplier.controller');
const { authenticate, authorize } = require('../middleware/auth.middleware');
const validate = require('../middleware/validate.middleware');
const {
  supplierSchema,
  supplierStatusSchema,
  supplierProductSchema,
  locationSchema
} = require('../validators/inventory.validator');

const router = express.Router();
router.use(authenticate, authorize('ADMIN', 'SUPER_ADMIN'));

router.get('/', controller.listSuppliers);
router.post('/', validate(supplierSchema), controller.createSupplier);
router.patch('/:supplierId/status', validate(supplierStatusSchema), controller.updateSupplierStatus);
router.post('/:supplierId/products', validate(supplierProductSchema), controller.addSupplierProduct);
router.post('/locations', validate(locationSchema), controller.createLocation);

module.exports = router;
