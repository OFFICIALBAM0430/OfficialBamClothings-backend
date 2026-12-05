'use strict';

const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

module.exports = sequelize.define('SupplierPayoutDestination', {
  id: { type: DataTypes.BIGINT, primaryKey: true, autoIncrement: true },
  supplier_id: { type: DataTypes.BIGINT, allowNull: false },
  provider: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'PAYSTACK' },
  recipient_code: { type: DataTypes.STRING(100), allowNull: false, unique: true },
  recipient_name: { type: DataTypes.STRING(180), allowNull: false },
  account_name: { type: DataTypes.STRING(180), allowNull: false },
  account_number_last4: { type: DataTypes.STRING(4), allowNull: false },
  bank_code: { type: DataTypes.STRING(20), allowNull: false },
  bank_name: { type: DataTypes.STRING(150), allowNull: false },
  currency_code: { type: DataTypes.STRING(3), allowNull: false },
  status: { type: DataTypes.STRING(30), allowNull: false, defaultValue: 'PENDING_VERIFICATION' },
  created_by: { type: DataTypes.BIGINT, allowNull: false },
  verified_by: { type: DataTypes.BIGINT, allowNull: true },
  revoked_by: { type: DataTypes.BIGINT, allowNull: true },
  verified_at: { type: DataTypes.DATE, allowNull: true },
  revoked_at: { type: DataTypes.DATE, allowNull: true },
  revocation_reason: { type: DataTypes.STRING(500), allowNull: true }
}, {
  tableName: 'supplier_payout_destinations',
  timestamps: true,
  underscored: true,
  indexes: [
    { fields: ['supplier_id', 'status'] },
    { fields: ['status', 'created_at'] }
  ]
});
