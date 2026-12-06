'use strict';

const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

module.exports = sequelize.define('Coupon', {
  id: { type: DataTypes.BIGINT, primaryKey: true, autoIncrement: true },
  code: { type: DataTypes.STRING(40), allowNull: false, unique: true },
  discount_type: { type: DataTypes.STRING(20), allowNull: false },
  discount_value: { type: DataTypes.BIGINT, allowNull: false },
  currency_code: { type: DataTypes.STRING(3), allowNull: true },
  min_subtotal_minor: { type: DataTypes.BIGINT, allowNull: false, defaultValue: 0 },
  max_discount_minor: { type: DataTypes.BIGINT, allowNull: true },
  starts_at: { type: DataTypes.DATE, allowNull: true },
  expires_at: { type: DataTypes.DATE, allowNull: true },
  usage_limit: { type: DataTypes.INTEGER, allowNull: true },
  usage_count: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
  per_user_limit: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 1 },
  is_active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true }
}, { tableName: 'coupons', timestamps: true, underscored: true });
