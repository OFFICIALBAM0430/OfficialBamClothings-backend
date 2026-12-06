const express = require('express');
const controller = require('../controllers/catalogue.controller');
const { authenticate, authorize } = require('../middleware/auth.middleware');
const validate = require('../middleware/validate.middleware');
const { productImageUpload } = require('../middleware/product-image-upload.middleware');
const schemas = require('../validators/catalogue.validator');

const router = express.Router();
const adminOnly = [authenticate, authorize('ADMIN', 'SUPER_ADMIN')];

const validateParams = (schema) => (req, res, next) => {
  const { error, value } = schema.validate(req.params, { abortEarly: false, convert: true });
  if (error) return res.status(400).json({ success: false, message: 'Invalid resource ID.' });
  req.validatedParams = value;
  return next();
};

router.get('/categories', controller.listCategories);
router.get('/products', controller.validateQuery(schemas.listQuerySchema), controller.listProducts);
router.get('/products/:slug', controller.getProduct);
router.get('/admin/products', ...adminOnly, controller.validateQuery(schemas.listQuerySchema), controller.listAdminProducts);

router.post('/admin/categories', ...adminOnly, validate(schemas.categorySchema), controller.createCategory);
router.patch('/admin/categories/:id', ...adminOnly, validateParams(schemas.idParams), validate(schemas.categoryUpdateSchema), controller.updateCategory);
router.delete('/admin/categories/:id', ...adminOnly, validateParams(schemas.idParams), controller.deactivateCategory);

router.post('/admin/products', ...adminOnly, validate(schemas.productCreateSchema), controller.createProduct);
router.patch('/admin/products/:id', ...adminOnly, validateParams(schemas.idParams), validate(schemas.productUpdateSchema), controller.updateProduct);
router.delete('/admin/products/:id', ...adminOnly, validateParams(schemas.idParams), controller.archiveProduct);

router.post('/admin/products/:productId/variants', ...adminOnly, validateParams(schemas.productParams), validate(schemas.variantSchema), controller.createVariant);
router.patch('/admin/variants/:id', ...adminOnly, validateParams(schemas.idParams), validate(schemas.variantUpdateSchema), controller.updateVariant);
router.post(
  '/admin/products/:productId/images/upload',
  ...adminOnly,
  validateParams(schemas.productParams),
  productImageUpload,
  validate(schemas.imageUploadSchema),
  controller.uploadProductImage
);
router.post('/admin/products/:productId/images', ...adminOnly, validateParams(schemas.productParams), validate(schemas.imageSchema), controller.addProductImage);
router.delete('/admin/images/:id', ...adminOnly, validateParams(schemas.idParams), controller.deleteProductImage);

module.exports = router;
