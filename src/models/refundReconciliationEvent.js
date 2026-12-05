'use strict';

const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

module.exports = sequelize.define('RefundReconciliationEvent', {
  id: { type: DataTypes.BIGINT, primaryKey: true, autoIncrement: true },
  refund_id: { type: DataTypes.BIGINT, allowNull: false },
  admin_user_id: { type: DataTypes.BIGINT, allowNull: false },
  action: { type: DataTypes.STRING(40), allowNull: false },
  outcome: { type: DataTypes.STRING(30), allowNull: false },
  provider_status: { type: DataTypes.STRING(40), allowNull: true },
  details: { type: DataTypes.TEXT, allowNull: true }
}, { tableName: 'refund_reconciliation_events', timestamps: true, underscored: true });
