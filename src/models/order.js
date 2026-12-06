const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');
module.exports = sequelize.define('Order', {
  id: { type: DataTypes.BIGINT, primaryKey: true, autoIncrement: true },
  order_number: { type: DataTypes.STRING(40), allowNull: false, unique: true },
  user_id: { type: DataTypes.BIGINT, allowNull: false },
  shipping_address: { type: DataTypes.JSONB, allowNull: false },
  billing_address: { type: DataTypes.JSONB, allowNull: true },
  currency_code: { type: DataTypes.STRING(3), allowNull: false },
  subtotal_minor: { type: DataTypes.BIGINT, allowNull: false },
  shipping_minor: { type: DataTypes.BIGINT, allowNull: false, defaultValue: 0 },
  discount_minor: { type: DataTypes.BIGINT, allowNull: false, defaultValue: 0 },
  coupon_code: { type: DataTypes.STRING(40), allowNull: true },
  total_minor: { type: DataTypes.BIGINT, allowNull: false },
  order_status: { type: DataTypes.STRING(30), allowNull: false, defaultValue: 'PENDING_PAYMENT' },
  payment_status: { type: DataTypes.STRING(30), allowNull: false, defaultValue: 'UNPAID' },
  fulfilment_status: { type: DataTypes.STRING(30), allowNull: false, defaultValue: 'UNFULFILLED' },
  reservation_expires_at: { type: DataTypes.DATE, allowNull: false },
  delivered_at: { type: DataTypes.DATE, allowNull: true },
  return_window_ends_at: { type: DataTypes.DATE, allowNull: true },
  delivered_by: { type: DataTypes.BIGINT, allowNull: true },
  idempotency_key: { type: DataTypes.STRING(100), allowNull: false }
}, { tableName: 'orders', timestamps: true, underscored: true, indexes: [{ unique: true, fields: ['user_id','idempotency_key'] }] });