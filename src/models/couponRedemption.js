'use strict';

const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

module.exports = sequelize.define('CouponRedemption', {
  id: { type: DataTypes.BIGINT, primaryKey: true, autoIncrement: true },
  coupon_id: { type: DataTypes.BIGINT, allowNull: false },
  user_id: { type: DataTypes.BIGINT, allowNull: false },
  order_id: { type: DataTypes.BIGINT, allowNull: false, unique: true },
  discount_minor: { type: DataTypes.BIGINT, allowNull: false },
  currency_code: { type: DataTypes.STRING(3), allowNull: false }
}, { tableName: 'coupon_redemptions', timestamps: true, underscored: true });
