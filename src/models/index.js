const Role = require('./role');
const User = require('./user');
const Address = require('./address');
const Category = require('./category');
const Product = require('./product');
const ProductVariant = require('./productVariant');
const ProductImage = require('./productImage');
const Supplier = require('./supplier');
const SupplierPayout = require('./supplierPayout');
const SupplierPayoutDestination = require('./supplierPayoutDestination');
const SupplierProduct = require('./supplierProduct');
const InventoryLocation = require('./inventoryLocation');
const Inventory = require('./inventory');
const InventoryMovement = require('./inventoryMovement');
const StockReservation = require('./stockReservation');
const EmailVerificationToken = require('./emailVerificationToken');
const PasswordResetToken = require('./passwordResetToken');
const WishlistItem = require('./wishlistItem');
const Coupon = require('./coupon');
const CouponRedemption = require('./couponRedemption');
const AuthSession = require('./authSession');
const AdminMfaCredential = require('./adminMfaCredential');
const Cart = require('./cart');
const CartItem = require('./cartItem');
const Order = require('./order');
const OrderItem = require('./orderItem');
const Payment = require('./payment');
const Refund = require('./refund');
const RefundReconciliationEvent = require('./refundReconciliationEvent');
const FinancialAuditLog = require('./financialAuditLog');
const FinancialAuditOutbox = require('./financialAuditOutbox');
const Notification = require('./notification');
const NotificationOutbox = require('./notificationOutbox');
const EmailNotificationOutbox = require('./emailNotificationOutbox');
const NotificationPreference = require('./notificationPreference');
const WebhookEvent = require('./webhookEvent');
const LedgerAccount = require('./ledgerAccount');
const LedgerTransaction = require('./ledgerTransaction');
const LedgerEntry = require('./ledgerEntry');
const ShippingZone = require('./shippingZone');
const ShippingRate = require('./shippingRate');
const ShippingQuote = require('./shippingQuote');
const MerchantRelease = require('./merchantRelease');
const Shipment = require('./shipment');
const ShipmentCheckpoint = require('./shipmentCheckpoint');

// Identity relationships
Role.hasMany(User, { foreignKey: 'role_id', as: 'users' });
User.belongsTo(Role, { foreignKey: 'role_id', as: 'role' });
User.hasMany(Address, { foreignKey: 'user_id', as: 'addresses' });
User.hasMany(WishlistItem, { foreignKey: 'user_id', as: 'wishlistItems' });
WishlistItem.belongsTo(User, { foreignKey: 'user_id', as: 'user' });
Address.belongsTo(User, { foreignKey: 'user_id', as: 'user' });

Product.hasMany(WishlistItem, { foreignKey: 'product_id', as: 'wishlistEntries' });
WishlistItem.belongsTo(Product, { foreignKey: 'product_id', as: 'product' });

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
Supplier.hasMany(SupplierPayout, { foreignKey: 'supplier_id', as: 'payouts' });
Supplier.hasMany(SupplierPayoutDestination, { foreignKey: 'supplier_id', as: 'payoutDestinations' });
SupplierPayoutDestination.belongsTo(Supplier, { foreignKey: 'supplier_id', as: 'supplier' });
User.hasMany(SupplierPayoutDestination, { foreignKey: 'created_by', as: 'createdSupplierPayoutDestinations' });
User.hasMany(SupplierPayoutDestination, { foreignKey: 'verified_by', as: 'verifiedSupplierPayoutDestinations' });
User.hasMany(SupplierPayoutDestination, { foreignKey: 'revoked_by', as: 'revokedSupplierPayoutDestinations' });
SupplierPayoutDestination.belongsTo(User, { foreignKey: 'created_by', as: 'creator' });
SupplierPayoutDestination.belongsTo(User, { foreignKey: 'verified_by', as: 'verifier' });
SupplierPayoutDestination.belongsTo(User, { foreignKey: 'revoked_by', as: 'revoker' });
SupplierPayout.belongsTo(Supplier, { foreignKey: 'supplier_id', as: 'supplier' });
User.hasMany(SupplierPayout, { foreignKey: 'requested_by', as: 'requestedSupplierPayouts' });
User.hasMany(SupplierPayout, { foreignKey: 'approved_by', as: 'approvedSupplierPayouts' });
User.hasMany(SupplierPayout, { foreignKey: 'rejected_by', as: 'rejectedSupplierPayouts' });
SupplierPayout.belongsTo(User, { foreignKey: 'requested_by', as: 'requestingAdmin' });
SupplierPayout.belongsTo(User, { foreignKey: 'approved_by', as: 'approvingAdmin' });
SupplierPayout.belongsTo(User, { foreignKey: 'rejected_by', as: 'rejectingAdmin' });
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
User.hasOne(AdminMfaCredential, { foreignKey: 'user_id', as: 'adminMfaCredential' });
AdminMfaCredential.belongsTo(User, { foreignKey: 'user_id', as: 'user' });
AuthSession.belongsTo(User, { foreignKey: 'user_id', as: 'user' });

// Shipping relationships
ShippingZone.hasMany(ShippingRate, { foreignKey: 'zone_id', as: 'rates' });
ShippingRate.belongsTo(ShippingZone, { foreignKey: 'zone_id', as: 'zone' });
ShippingRate.hasMany(ShippingQuote, { foreignKey: 'shipping_rate_id', as: 'quotes' });
ShippingQuote.belongsTo(ShippingRate, { foreignKey: 'shipping_rate_id', as: 'rate' });
User.hasMany(ShippingQuote, { foreignKey: 'user_id', as: 'shippingQuotes' });
ShippingQuote.belongsTo(User, { foreignKey: 'user_id', as: 'user' });
Cart.hasMany(ShippingQuote, { foreignKey: 'cart_id', as: 'shippingQuotes' });
ShippingQuote.belongsTo(Cart, { foreignKey: 'cart_id', as: 'cart' });
Address.hasMany(ShippingQuote, { foreignKey: 'shipping_address_id', as: 'shippingQuotes' });
ShippingQuote.belongsTo(Address, { foreignKey: 'shipping_address_id', as: 'shippingAddress' });

// Cart, order and payment relationships
User.hasOne(Cart, { foreignKey: 'user_id', as: 'cart' });
Cart.belongsTo(User, { foreignKey: 'user_id', as: 'user' });
Cart.hasMany(CartItem, { foreignKey: 'cart_id', as: 'items', onDelete: 'CASCADE' });
CartItem.belongsTo(Cart, { foreignKey: 'cart_id', as: 'cart' });
ProductVariant.hasMany(CartItem, { foreignKey: 'variant_id', as: 'cartItems' });
CartItem.belongsTo(ProductVariant, { foreignKey: 'variant_id', as: 'variant' });

User.hasMany(Order, { foreignKey: 'user_id', as: 'orders' });
Order.belongsTo(User, { foreignKey: 'user_id', as: 'customer' });
Order.hasMany(OrderItem, { foreignKey: 'order_id', as: 'items' });
Order.hasMany(SupplierPayout, { foreignKey: 'order_id', as: 'supplierPayouts' });
SupplierPayout.belongsTo(Order, { foreignKey: 'order_id', as: 'order' });
OrderItem.belongsTo(Order, { foreignKey: 'order_id', as: 'order' });
Order.hasMany(Payment, { foreignKey: 'order_id', as: 'payments' });
Payment.belongsTo(Order, { foreignKey: 'order_id', as: 'order' });
Order.hasMany(Refund, { foreignKey: 'order_id', as: 'refunds' });
Order.hasOne(MerchantRelease, { foreignKey: 'order_id', as: 'merchantRelease' });
Order.hasMany(Shipment, { foreignKey: 'order_id', as: 'shipments' });
Shipment.belongsTo(Order, { foreignKey: 'order_id', as: 'order' });
Shipment.hasMany(ShipmentCheckpoint, { foreignKey: 'shipment_id', as: 'checkpoints' });
ShipmentCheckpoint.belongsTo(Shipment, { foreignKey: 'shipment_id', as: 'shipment' });
User.hasMany(Shipment, { foreignKey: 'created_by', as: 'createdShipments' });
Shipment.belongsTo(User, { foreignKey: 'created_by', as: 'creator' });
MerchantRelease.belongsTo(Order, { foreignKey: 'order_id', as: 'order' });
Refund.belongsTo(Order, { foreignKey: 'order_id', as: 'order' });
Payment.hasMany(Refund, { foreignKey: 'payment_id', as: 'refunds' });
Refund.belongsTo(Payment, { foreignKey: 'payment_id', as: 'payment' });
Refund.hasMany(RefundReconciliationEvent, { foreignKey: 'refund_id', as: 'reconciliationEvents' });
RefundReconciliationEvent.belongsTo(Refund, { foreignKey: 'refund_id', as: 'refund' });
User.hasMany(RefundReconciliationEvent, { foreignKey: 'admin_user_id', as: 'refundReconciliationActions' });
RefundReconciliationEvent.belongsTo(User, { foreignKey: 'admin_user_id', as: 'admin' });
User.hasMany(FinancialAuditLog, { foreignKey: 'admin_user_id', as: 'financialAuditLogs' });
User.hasMany(Notification, { foreignKey: 'user_id', as: 'notifications' });
User.hasMany(NotificationOutbox, { foreignKey: 'user_id', as: 'notificationOutboxEvents' });
User.hasMany(EmailNotificationOutbox, { foreignKey: 'user_id', as: 'emailNotificationOutboxEvents' });
User.hasOne(NotificationPreference, { foreignKey: 'user_id', as: 'notificationPreferences' });
NotificationPreference.belongsTo(User, { foreignKey: 'user_id', as: 'user' });
EmailNotificationOutbox.belongsTo(User, { foreignKey: 'user_id', as: 'user' });
NotificationOutbox.belongsTo(User, { foreignKey: 'user_id', as: 'user' });
Notification.belongsTo(User, { foreignKey: 'user_id', as: 'user' });
FinancialAuditLog.belongsTo(User, { foreignKey: 'admin_user_id', as: 'admin' });
Product.hasMany(OrderItem, { foreignKey: 'product_id', as: 'orderItems' });
OrderItem.belongsTo(Product, { foreignKey: 'product_id', as: 'product' });
ProductVariant.hasMany(OrderItem, { foreignKey: 'variant_id', as: 'orderItems' });
OrderItem.belongsTo(ProductVariant, { foreignKey: 'variant_id', as: 'variant' });
Inventory.hasMany(OrderItem, { foreignKey: 'inventory_id', as: 'orderItems' });
OrderItem.belongsTo(Inventory, { foreignKey: 'inventory_id', as: 'inventory' });
StockReservation.hasOne(OrderItem, { foreignKey: 'stock_reservation_id', as: 'orderItem' });
OrderItem.belongsTo(StockReservation, { foreignKey: 'stock_reservation_id', as: 'stockReservation' });
Supplier.hasMany(OrderItem, { foreignKey: 'supplier_id', as: 'orderItems' });
OrderItem.belongsTo(Supplier, { foreignKey: 'supplier_id', as: 'supplier' });
LedgerTransaction.hasMany(LedgerEntry, { foreignKey: 'transaction_id', as: 'entries' });
LedgerEntry.belongsTo(LedgerTransaction, { foreignKey: 'transaction_id', as: 'transaction' });
LedgerAccount.hasMany(LedgerEntry, { foreignKey: 'account_id', as: 'entries' });
LedgerEntry.belongsTo(LedgerAccount, { foreignKey: 'account_id', as: 'account' });

module.exports = {
  Role,
  User,
  Address,
  Category,
  Product,
  ProductVariant,
  ProductImage,
  Supplier,
  SupplierPayout,
  SupplierPayoutDestination,
  SupplierProduct,
  InventoryLocation,
  Inventory,
  InventoryMovement,
  StockReservation,
  EmailVerificationToken,
  PasswordResetToken,
  WishlistItem,
  Coupon,
  CouponRedemption,
  AuthSession,
  AdminMfaCredential,
  Cart,
  CartItem,
  Order,
  OrderItem,
  Payment,
  Refund,
  RefundReconciliationEvent,
  FinancialAuditLog,
  FinancialAuditOutbox,
  Notification,
  NotificationOutbox,
  EmailNotificationOutbox,
  NotificationPreference,
  WebhookEvent,
  LedgerAccount,
  LedgerTransaction,
  LedgerEntry,
  ShippingZone,
  ShippingRate,
  ShippingQuote,
  MerchantRelease,
  Shipment,
  ShipmentCheckpoint
};
