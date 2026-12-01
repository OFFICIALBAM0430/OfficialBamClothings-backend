const Role = require('./Role');
const User = require('./User');
const Address = require('./Address');
const Category = require('./Category');
const Product = require('./Product');
const ProductVariant = require('./ProductVariant');
const ProductImage = require('./ProductImage');
// Identity relationships
Role.hasMany(User, {
  foreignKey: 'role_id',
  as: 'users'
});
User.belongsTo(Role, {
  foreignKey: 'role_id',
  as: 'role'
});
User.hasMany(Address, {
  foreignKey: 'user_id',
  as: 'addresses'
});
Address.belongsTo(User, {
  foreignKey: 'user_id',
  as: 'user'
});
// Category relationships
Category.hasMany(Category, {
  foreignKey: 'parent_id',
  as: 'subcategories'
});
Category.belongsTo(Category, {
  foreignKey: 'parent_id',
  as: 'parent'
});
Category.hasMany(Product, {
  foreignKey: 'category_id',
  as: 'products'
});
Product.belongsTo(Category, {
  foreignKey: 'category_id',
  as: 'category'
});
// Product relationships
Product.hasMany(ProductVariant, {
  foreignKey: 'product_id',
  as: 'variants'
});
ProductVariant.belongsTo(Product, {
  foreignKey: 'product_id',
  as: 'product'
});
Product.hasMany(ProductImage, {
  foreignKey: 'product_id',
  as: 'images'
});
ProductImage.belongsTo(Product, {
  foreignKey: 'product_id',
  as: 'product'
});
// Variant image relationships
ProductVariant.hasMany(ProductImage, {
  foreignKey: 'variant_id',
  as: 'images'
});
ProductImage.belongsTo(ProductVariant, {
  foreignKey: 'variant_id',
  as: 'variant'
});
module.exports = {
  Role,
  User,
  Address,
  Category,
  Product,
  ProductVariant,
  ProductImage
};