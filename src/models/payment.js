const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');
module.exports = sequelize.define('Payment', {
  id: { type: DataTypes.BIGINT, primaryKey: true, autoIncrement: true },
  order_id: { type: DataTypes.BIGINT, allowNull: false },
  provider: { type: DataTypes.STRING(30), allowNull: false },
  provider_reference: { type: DataTypes.STRING(120), allowNull: true, unique: true },
  amount_minor: { type: DataTypes.BIGINT, allowNull: false },
  currency_code: { type: DataTypes.STRING(3), allowNull: false },
  status: { type: DataTypes.STRING(30), allowNull: false, defaultValue: 'INITIATED' },
  verified_at: { type: DataTypes.DATE, allowNull: true },
  raw_response: { type: DataTypes.JSONB, allowNull: true }
}, { tableName: 'payments', timestamps: true, underscored: true });