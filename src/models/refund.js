const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');
module.exports = sequelize.define('Refund', {
  id: { type: DataTypes.BIGINT, primaryKey: true, autoIncrement: true },
  order_id: { type: DataTypes.BIGINT, allowNull: false },
  payment_id: { type: DataTypes.BIGINT, allowNull: false },
  amount_minor: { type: DataTypes.BIGINT, allowNull: false },
  currency_code: { type: DataTypes.STRING(3), allowNull: false },
  reason: { type: DataTypes.STRING(500), allowNull: false },
  status: { type: DataTypes.STRING(30), allowNull: false, defaultValue: 'PENDING' },
  provider_reference: { type: DataTypes.STRING(120), allowNull: true, unique: true },
  provider_refund_id: { type: DataTypes.STRING(80), allowNull: true, unique: true },
  provider_status: { type: DataTypes.STRING(40), allowNull: true },
  requested_by: { type: DataTypes.BIGINT, allowNull: true },
  processed_at: { type: DataTypes.DATE, allowNull: true },
  completed_at: { type: DataTypes.DATE, allowNull: true }
}, { tableName: 'refunds', timestamps: true, underscored: true });