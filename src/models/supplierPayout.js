'use strict';

const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

module.exports = sequelize.define('SupplierPayout', {
  id: { type: DataTypes.BIGINT, primaryKey: true, autoIncrement: true },
  payout_reference: { type: DataTypes.STRING(100), allowNull: false, unique: true },
  order_id: { type: DataTypes.BIGINT, allowNull: false },
  supplier_id: { type: DataTypes.BIGINT, allowNull: false },
  amount_minor: { type: DataTypes.BIGINT, allowNull: false },
  currency_code: { type: DataTypes.STRING(3), allowNull: false },
  status: { type: DataTypes.STRING(32), allowNull: false, defaultValue: 'PENDING_APPROVAL' },
  requested_by: { type: DataTypes.BIGINT, allowNull: false },
  approved_by: { type: DataTypes.BIGINT, allowNull: true },
  rejected_by: { type: DataTypes.BIGINT, allowNull: true },
  approval_note: { type: DataTypes.STRING(1000), allowNull: true },
  rejection_reason: { type: DataTypes.STRING(1000), allowNull: true },
  approved_at: { type: DataTypes.DATE, allowNull: true },
  rejected_at: { type: DataTypes.DATE, allowNull: true },
  cancelled_at: { type: DataTypes.DATE, allowNull: true },
  cancellation_reason: { type: DataTypes.STRING(1000), allowNull: true },
  transfer_reference: { type: DataTypes.STRING(50), allowNull: true, unique: true },
  transfer_code: { type: DataTypes.STRING(100), allowNull: true },
  transfer_provider_id: { type: DataTypes.STRING(100), allowNull: true },
  transfer_status: { type: DataTypes.STRING(30), allowNull: true },
  transfer_initiated_by: { type: DataTypes.BIGINT, allowNull: true },
  transfer_initiated_at: { type: DataTypes.DATE, allowNull: true },
  transfer_completed_at: { type: DataTypes.DATE, allowNull: true },
  transfer_failure_reason: { type: DataTypes.STRING(1000), allowNull: true }
}, {
  tableName: 'supplier_payouts',
  timestamps: true,
  underscored: true,
  indexes: [{ unique: true, fields: ['order_id', 'supplier_id'] }, { fields: ['status', 'created_at'] }]
});
