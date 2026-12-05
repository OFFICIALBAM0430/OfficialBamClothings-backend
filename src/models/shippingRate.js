const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');
module.exports = sequelize.define('ShippingRate', {
  id: { type: DataTypes.BIGINT, primaryKey: true, autoIncrement: true },
  zone_id: { type: DataTypes.BIGINT, allowNull: false },
  name: { type: DataTypes.STRING(120), allowNull: false },
  service_code: { type: DataTypes.STRING(50), allowNull: false },
  currency_code: { type: DataTypes.STRING(3), allowNull: false },
  flat_rate_minor: { type: DataTypes.BIGINT, allowNull: false, validate: { min: 0 } },
  free_shipping_threshold_minor: { type: DataTypes.BIGINT, allowNull: true, validate: { min: 0 } },
  min_delivery_days: { type: DataTypes.INTEGER, allowNull: false, validate: { min: 1 } },
  max_delivery_days: { type: DataTypes.INTEGER, allowNull: false, validate: { min: 1 } },
  is_active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true }
}, { tableName: 'shipping_rates', timestamps: true, underscored: true });