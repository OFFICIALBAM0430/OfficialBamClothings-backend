const Role = require('./role');
const User = require('./user');
const Address = require('./address');
const Category = require('./category');
const Product = require('./product');
const ProductVariant = require('./productVariant');
const ProductImage = require('./productImage');
const Supplier = require('./supplier');
const SupplierProduct = require('./supplierProduct');
const InventoryLocation = require('./inventoryLocation');
const Inventory = require('./inventory');
const InventoryMovement = require('./inventoryMovement');
const StockReservation = require('./stockReservation');
const EmailVerificationToken = require('./emailVerificationToken');
const AuthSession = require('./authSession');

// Identity relationships
Role.hasMany(User, { foreignKey: 'role_id', as: 'users' });
User.belongsTo(Role, { foreignKey: 'role_id', as: 'role' });
User.hasMany(Address, { foreignKey: 'user_id', as: 'addresses' });
Address.belongsTo(User, { foreignKey: 'user_id', as: 'user' });

// Category relationships
Category.hasMany(Category, { foreignKey: 'parent_id', as: 'subcategories' });
Category.belongsTo(Category, { foreignKey: 'parent_id', as: 'parent' });
Category.hasMany(Product, { foreignKey: 'category_id', as: 'products' });
Product.belongsTo(Category, { foreignKey: 'category_id', as: 'category' });

// Product relationships
Product.hasMany(ProductVariant, { foreignKey: 'product_id', as: 'variants' });
ProductVariant.belongsTo(Product, { foreignKey: 'product_id', as: 'product' });
Product.hasMany(ProductImage, { foreignKey: 'product_id', as: 'images' });
ProductImage.belongsTo(Product, { foreignKey: 'product_id', as: 'product' });
ProductVariant.hasMany(ProductImage, { foreignKey: 'variant_id', as: 'images' });
ProductImage.belongsTo(ProductVariant, { foreignKey: 'variant_id', as: 'variant' });

// Supplier relationships
Supplier.hasMany(SupplierProduct, { foreignKey: 'supplier_id', as: 'supplierProducts' });
SupplierProduct.belongsTo(Supplier, { foreignKey: 'supplier_id', as: 'supplier' });
ProductVariant.hasMany(SupplierProduct, { foreignKey: 'variant_id', as: 'supplierProducts' });
SupplierProduct.belongsTo(ProductVariant, { foreignKey: 'variant_id', as: 'variant' });
Supplier.hasMany(InventoryLocation, { foreignKey: 'supplier_id', as: 'locations' });
InventoryLocation.belongsTo(Supplier, { foreignKey: 'supplier_id', as: 'supplier' });

// Inventory relationships
ProductVariant.hasMany(Inventory, { foreignKey: 'variant_id', as: 'inventoryRecords' });
Inventory.belongsTo(ProductVariant, { foreignKey: 'variant_id', as: 'variant' });
InventoryLocation.hasMany(Inventory, { foreignKey: 'location_id', as: 'inventoryRecords' });
Inventory.belongsTo(InventoryLocation, { foreignKey: 'location_id', as: 'location' });
Supplier.hasMany(Inventory, { foreignKey: 'supplier_id', as: 'inventoryRecords' });
Inventory.belongsTo(Supplier, { foreignKey: 'supplier_id', as: 'supplier' });

Inventory.hasMany(InventoryMovement, { foreignKey: 'inventory_id', as: 'movements' });
InventoryMovement.belongsTo(Inventory, { foreignKey: 'inventory_id', as: 'inventory' });
User.hasMany(InventoryMovement, { foreignKey: 'created_by', as: 'inventoryMovements' });
InventoryMovement.belongsTo(User, { foreignKey: 'created_by', as: 'creator' });

Inventory.hasMany(StockReservation, { foreignKey: 'inventory_id', as: 'reservations' });
StockReservation.belongsTo(Inventory, { foreignKey: 'inventory_id', as: 'inventory' });

User.hasMany(EmailVerificationToken, { foreignKey: 'user_id', as: 'emailVerificationTokens' });
EmailVerificationToken.belongsTo(User, { foreignKey: 'user_id', as: 'user' });
User.hasMany(AuthSession, { foreignKey: 'user_id', as: 'authSessions' });
AuthSession.belongsTo(User, { foreignKey: 'user_id', as: 'user' });

module.exports = {
  Role,
  User,
  Address,
  Category,
  Product,
  ProductVariant,
  ProductImage,
  Supplier,
  SupplierProduct,
  InventoryLocation,
  Inventory,
  InventoryMovement,
  StockReservation,
  EmailVerificationToken,
  AuthSession
};
