'use strict';

const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

module.exports = sequelize.define('MerchantRelease', {
  id: { type: DataTypes.BIGINT, primaryKey: true, autoIncrement: true },
  order_id: { type: DataTypes.BIGINT, allowNull: false, unique: true },
  amount_minor: { type: DataTypes.BIGINT, allowNull: false },
  currency_code: { type: DataTypes.STRING(3), allowNull: false },
  status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'RELEASED_TO_PAYABLE' },
  ledger_reference: { type: DataTypes.STRING(120), allowNull: false, unique: true },
  released_at: { type: DataTypes.DATE, allowNull: false }
}, { tableName: 'merchant_releases', timestamps: true, underscored: true });
