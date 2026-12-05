const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');
module.exports = sequelize.define('ShippingQuote', {
  id: { type: DataTypes.UUID, primaryKey: true },
  user_id: { type: DataTypes.BIGINT, allowNull: false },
  cart_id: { type: DataTypes.BIGINT, allowNull: false },
  shipping_rate_id: { type: DataTypes.BIGINT, allowNull: false },
  shipping_address_id: { type: DataTypes.BIGINT, allowNull: false },
  currency_code: { type: DataTypes.STRING(3), allowNull: false },
  subtotal_minor: { type: DataTypes.BIGINT, allowNull: false },
  shipping_minor: { type: DataTypes.BIGINT, allowNull: false },
  expires_at: { type: DataTypes.DATE, allowNull: false },
  status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'ACTIVE' }
}, { tableName: 'shipping_quotes', timestamps: true, underscored: true });