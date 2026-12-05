'use strict';

const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

module.exports = sequelize.define('FinancialAuditOutbox', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  admin_user_id: { type: DataTypes.BIGINT, allowNull: false },
  action: { type: DataTypes.STRING(80), allowNull: false },
  entity_type: { type: DataTypes.STRING(40), allowNull: false },
  entity_id: { type: DataTypes.STRING(100), allowNull: false },
  outcome: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'SUCCESS' },
  metadata: { type: DataTypes.JSONB, allowNull: false, defaultValue: {} },
  ip_address: { type: DataTypes.STRING(64), allowNull: true },
  user_agent: { type: DataTypes.STRING(500), allowNull: true },
  status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'PENDING' },
  attempts: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
  next_attempt_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
  last_error_code: { type: DataTypes.STRING(80), allowNull: true },
  delivered_at: { type: DataTypes.DATE, allowNull: true }
}, {
  tableName: 'financial_audit_outbox',
  timestamps: true,
  underscored: true,
  indexes: [
    { fields: ['status', 'next_attempt_at'] },
    { fields: ['admin_user_id', 'created_at'] }
  ]
});