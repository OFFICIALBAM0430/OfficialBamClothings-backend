'use strict';

const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

module.exports = sequelize.define('FinancialAuditLog', {
  id: { type: DataTypes.BIGINT, primaryKey: true, autoIncrement: true },
  outbox_event_id: { type: DataTypes.UUID, allowNull: true, unique: true },
  admin_user_id: { type: DataTypes.BIGINT, allowNull: false },
  action: { type: DataTypes.STRING(80), allowNull: false },
  entity_type: { type: DataTypes.STRING(40), allowNull: false },
  entity_id: { type: DataTypes.STRING(100), allowNull: false },
  outcome: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'SUCCESS' },
  metadata: { type: DataTypes.JSONB, allowNull: false, defaultValue: {} },
  ip_address: { type: DataTypes.STRING(64), allowNull: true },
  user_agent: { type: DataTypes.STRING(500), allowNull: true }
}, {
  tableName: 'financial_audit_logs',
  timestamps: true,
  underscored: true,
  updatedAt: false,
  hooks: {
    beforeUpdate() { throw new Error('Financial audit records are immutable.'); },
    beforeDestroy() { throw new Error('Financial audit records cannot be deleted.'); },
    beforeBulkUpdate() { throw new Error('Financial audit records are immutable.'); },
    beforeBulkDestroy() { throw new Error('Financial audit records cannot be deleted.'); }
  }
});
