const { Op } = require('sequelize');
const { sequelize } = require('../config/database');
const { Category, Product, ProductVariant, ProductImage } = require('../models');
const { uploadImageBuffer, deleteImage } = require('../config/cloudinary');
const { hasValidImageSignature } = require('../middleware/product-image-upload.middleware');
const { randomUUID } = require('crypto');

const sendValidationError = (res, error, message = 'Invalid request.') => res.status(400).json({
  success: false,
  message,
  errors: error.details.map((item) => item.message)
});

const validateQuery = (schema) => (req, res, next) => {
  const { error, value } = schema.validate(req.query, {
    abortEarly: false,
    stripUnknown: true,
    convert: true
  });
  if (error) return sendValidationError(res, error, 'Query validation failed.');
  req.catalogueQuery = value;
  return next();
};

const listCategories = async (req, res, next) => {
  try {
    const where = { is_active: true };
    const categories = await Category.findAll({
      where,
      order: [['display_order', 'ASC'], ['name', 'ASC']],
      include: [{ model: Category, as: 'subcategories', required: false, where: { is_active: true } }]
    });
    return res.status(200).json({ success: true, data: categories });
  } catch (error) { return next(error); }
};

const listProducts = async (req, res, next) => {
  try {
    const { page, limit, category, collection_type, featured, search, sort = 'NEWEST' } = req.catalogueQuery;
    const where = { status: 'ACTIVE' };
    if (collection_type) where.collection_type = collection_type;
    if (featured !== undefined) where.is_featured = featured;
    if (search) where[Op.or] = [
      { name: { [Op.iLike]: `%${search}%` } },
      { short_description: { [Op.iLike]: `%${search}%` } }
    ];
    const categoryInclude = {
      model: Category,
      as: 'category',
      attributes: ['id', 'name', 'slug'],
      where: { is_active: true },
      required: true
    };
    if (category) categoryInclude.where.slug = category;
    const { rows, count } = await Product.findAndCountAll({
      where,
      include: [
        categoryInclude,
        { model: ProductVariant, as: 'variants', where: { status: 'ACTIVE' }, required: false },
        { model: ProductImage, as: 'images', required: false }
      ],
      distinct: true,
      order: sort === 'PRICE_ASC' ? [[{ model: ProductVariant, as: 'variants' }, 'price_minor', 'ASC']] : sort === 'PRICE_DESC' ? [[{ model: ProductVariant, as: 'variants' }, 'price_minor', 'DESC']] : sort === 'NAME_ASC' ? [['name', 'ASC']] : [['created_at', 'DESC']],
      limit,
      offset: (page - 1) * limit
    });
    return res.status(200).json({
      success: true,
      data: rows,
      pagination: { page, limit, total: count, pages: Math.ceil(count / limit) }
    });
  } catch (error) { return next(error); }
};


const listAdminProducts = async (req, res, next) => {
  try {
    const { page, limit, category, collection_type, featured, search } = req.catalogueQuery;
    const where = {};
    if (collection_type) where.collection_type = collection_type;
    if (featured !== undefined) where.is_featured = featured;
    if (search) where[Op.or] = [
      { name: { [Op.iLike]: `%${search}%` } },
      { slug: { [Op.iLike]: `%${search}%` } }
    ];
    const categoryInclude = {
      model: Category,
      as: 'category',
      attributes: ['id', 'name', 'slug'],
      required: false
    };
    if (category) categoryInclude.where = { slug: category };
    const { rows, count } = await Product.findAndCountAll({
      where,
      include: [
        categoryInclude,
        { model: ProductVariant, as: 'variants', required: false },
        { model: ProductImage, as: 'images', required: false }
      ],
      distinct: true,
      order: [['created_at', 'DESC']],
      limit,
      offset: (page - 1) * limit
    });
    return res.status(200).json({
      success: true,
      data: rows,
      pagination: { page, limit, total: count, pages: Math.ceil(count / limit) }
    });
  } catch (error) { return next(error); }
};

const getProduct = async (req, res, next) => {
  try {
    const product = await Product.findOne({
      where: { slug: req.params.slug, status: 'ACTIVE' },
      include: [
        { model: Category, as: 'category', where: { is_active: true }, required: true },
        { model: ProductVariant, as: 'variants', where: { status: 'ACTIVE' }, required: false },
        { model: ProductImage, as: 'images', required: false }
      ]
    });
    if (!product) return res.status(404).json({ success: false, message: 'Product not found.' });
    return res.status(200).json({ success: true, data: product });
  } catch (error) { return next(error); }
};

const createCategory = async (req, res, next) => {
  try {
    if (req.body.parent_id) {
      const parent = await Category.findByPk(req.body.parent_id);
      if (!parent || !parent.is_active) return res.status(400).json({ success: false, message: 'Parent category does not exist or is inactive.' });
    }
    const category = await Category.create(req.body);
    return res.status(201).json({ success: true, data: category });
  } catch (error) { return next(error); }
};

const updateCategory = async (req, res, next) => {
  try {
    const category = await Category.findByPk(req.params.id);
    if (!category) return res.status(404).json({ success: false, message: 'Category not found.' });
    if (req.body.parent_id) {
      const parent = await Category.findByPk(req.body.parent_id);
      if (!parent || !parent.is_active) return res.status(400).json({ success: false, message: 'Parent category does not exist or is inactive.' });
    }
    if (req.body.parent_id && Number(req.body.parent_id) === Number(category.id)) {
      return res.status(400).json({ success: false, message: 'A category cannot be its own parent.' });
    }
    await category.update(req.body);
    return res.status(200).json({ success: true, data: category });
  } catch (error) { return next(error); }
};

const deactivateCategory = async (req, res, next) => {
  try {
    const category = await Category.findByPk(req.params.id);
    if (!category) return res.status(404).json({ success: false, message: 'Category not found.' });
    await category.update({ is_active: false });
    return res.status(200).json({ success: true, message: 'Category deactivated.' });
  } catch (error) { return next(error); }
};

const createProduct = async (req, res, next) => {
  try {
    const category = await Category.findByPk(req.body.category_id);
    if (!category || !category.is_active) return res.status(400).json({ success: false, message: 'Select an active category.' });
    const product = await Product.create({
      ...req.body,
      published_at: req.body.status === 'ACTIVE' ? new Date() : null
    });
    return res.status(201).json({ success: true, data: product });
  } catch (error) { return next(error); }
};

const updateProduct = async (req, res, next) => {
  try {
    const product = await Product.findByPk(req.params.id);
    if (!product) return res.status(404).json({ success: false, message: 'Product not found.' });
    if (req.body.category_id) {
      const category = await Category.findByPk(req.body.category_id);
      if (!category || !category.is_active) return res.status(400).json({ success: false, message: 'Select an active category.' });
    }
    const changes = { ...req.body };
    if (changes.status === 'ACTIVE' && product.status !== 'ACTIVE') changes.published_at = new Date();
    await product.update(changes);
    return res.status(200).json({ success: true, data: product });
  } catch (error) { return next(error); }
};

const archiveProduct = async (req, res, next) => {
  try {
    const product = await Product.findByPk(req.params.id);
    if (!product) return res.status(404).json({ success: false, message: 'Product not found.' });
    await product.update({ status: 'ARCHIVED', is_featured: false });
    return res.status(200).json({ success: true, message: 'Product archived.' });
  } catch (error) { return next(error); }
};

const createVariant = async (req, res, next) => {
  try {
    const product = await Product.findByPk(req.params.productId);
    if (!product) return res.status(404).json({ success: false, message: 'Product not found.' });
    const variant = await ProductVariant.create({ ...req.body, product_id: product.id });
    return res.status(201).json({ success: true, data: variant });
  } catch (error) { return next(error); }
};

const updateVariant = async (req, res, next) => {
  try {
    const variant = await ProductVariant.findByPk(req.params.id);
    if (!variant) return res.status(404).json({ success: false, message: 'Variant not found.' });
    await variant.update(req.body);
    return res.status(200).json({ success: true, data: variant });
  } catch (error) { return next(error); }
};

const addProductImage = async (req, res, next) => {
  try {
    const product = await Product.findByPk(req.params.productId);
    if (!product) return res.status(404).json({ success: false, message: 'Product not found.' });
    if (req.body.variant_id) {
      const variant = await ProductVariant.findOne({ where: { id: req.body.variant_id, product_id: product.id } });
      if (!variant) return res.status(400).json({ success: false, message: 'Image variant must belong to this product.' });
    }
    if (req.body.is_primary) {
      await ProductImage.update({ is_primary: false }, { where: { product_id: product.id } });
    }
    const image = await ProductImage.create({ ...req.body, product_id: product.id });
    return res.status(201).json({ success: true, data: image });
  } catch (error) { return next(error); }
};

const uploadProductImage = async (req, res, next) => {
  let uploadedAsset;
  try {
    if (!req.file) {
      return res.status(400).json({ success: false, message: 'Select an image file in the image field.' });
    }
    if (!hasValidImageSignature(req.file.buffer)) {
      return res.status(400).json({ success: false, message: 'The uploaded file is not a valid JPEG, PNG, or WebP image.' });
    }

    const product = await Product.findByPk(req.params.productId);
    if (!product) return res.status(404).json({ success: false, message: 'Product not found.' });

    if (req.body.variant_id) {
      const variant = await ProductVariant.findOne({
        where: { id: req.body.variant_id, product_id: product.id }
      });
      if (!variant) return res.status(400).json({ success: false, message: 'Image variant must belong to this product.' });
    }

    uploadedAsset = await uploadImageBuffer(req.file.buffer, {
      folder: `officialbamclothings/products/${product.id}`,
      public_id: `product-${product.id}-${randomUUID()}`,
      overwrite: false
    });

    const image = await sequelize.transaction(async (transaction) => {
      if (req.body.is_primary) {
        await ProductImage.update(
          { is_primary: false },
          { where: { product_id: product.id }, transaction }
        );
      }
      return ProductImage.create({
        product_id: product.id,
        variant_id: req.body.variant_id || null,
        image_url: uploadedAsset.secure_url,
        cloudinary_public_id: uploadedAsset.public_id,
        alt_text: req.body.alt_text || null,
        display_order: req.body.display_order,
        is_primary: req.body.is_primary
      }, { transaction });
    });

    return res.status(201).json({
      success: true,
      message: 'Product image uploaded successfully.',
      data: image
    });
  } catch (error) {
    if (uploadedAsset?.public_id) {
      try { await deleteImage(uploadedAsset.public_id); } catch (cleanupError) {
        console.error('Cloudinary cleanup failed after image upload error.');
      }
    }
    return next(error);
  }
};

const deleteProductImage = async (req, res, next) => {
  try {
    const image = await ProductImage.findByPk(req.params.id);
    if (!image) return res.status(404).json({ success: false, message: 'Product image not found.' });

    if (image.cloudinary_public_id) {
      try {
        await deleteImage(image.cloudinary_public_id);
      } catch (error) {
        const cleanupError = new Error('Image storage could not delete this asset. The database record was retained.');
        cleanupError.statusCode = 502;
        return next(cleanupError);
      }
    }

    await image.destroy();
    return res.status(200).json({ success: true, message: 'Product image deleted.' });
  } catch (error) { return next(error); }
};

module.exports = {
  validateQuery,
  listCategories,
  listProducts,
  listAdminProducts,
  getProduct,
  createCategory,
  updateCategory,
  deactivateCategory,
  createProduct,
  updateProduct,
  archiveProduct,
  createVariant,
  updateVariant,
  addProductImage,
  uploadProductImage,
  deleteProductImage
};
