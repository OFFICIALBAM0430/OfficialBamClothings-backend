'use strict';

const { WishlistItem, Product, Category, ProductImage, ProductVariant } = require('../models');
const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });

const listWishlist = async (userId) => WishlistItem.findAll({
  where: { user_id: userId },
  include: [{
    model: Product,
    as: 'product',
    required: true,
    where: { status: 'ACTIVE' },
    include: [
      { model: Category, as: 'category', attributes: ['id', 'name', 'slug'] },
      { model: ProductImage, as: 'images', attributes: ['id', 'image_url', 'alt_text', 'is_primary'] },
      { model: ProductVariant, as: 'variants', where: { status: 'ACTIVE' }, required: false }
    ]
  }],
  order: [['created_at', 'DESC']]
});

const addWishlistItem = async (userId, productId) => {
  const product = await Product.findOne({ where: { id: productId, status: 'ACTIVE' } });
  if (!product) throw fail(404, 'This product is not available to save.');
  const [item] = await WishlistItem.findOrCreate({
    where: { user_id: userId, product_id: productId },
    defaults: { user_id: userId, product_id: productId }
  });
  return item;
};

const removeWishlistItem = async (userId, productId) => {
  const deleted = await WishlistItem.destroy({ where: { user_id: userId, product_id: productId } });
  if (!deleted) throw fail(404, 'This product is not in your wishlist.');
  return { removed: true };
};

module.exports = { listWishlist, addWishlistItem, removeWishlistItem };
