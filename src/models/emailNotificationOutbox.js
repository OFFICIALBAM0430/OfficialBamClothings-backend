'use strict';

const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

module.exports = sequelize.define('EmailNotificationOutbox', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  user_id: { type: DataTypes.BIGINT, allowNull: false },
  type: { type: DataTypes.STRING(60), allowNull: false },
  title: { type: DataTypes.STRING(160), allowNull: false },
  message: { type: DataTypes.STRING(1000), allowNull: false },
  data: { type: DataTypes.JSONB, allowNull: false, defaultValue: {} },
  dedupe_key: { type: DataTypes.STRING(180), allowNull: false, unique: true },
  status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'PENDING' },
  attempts: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
  next_attempt_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
  last_error_code: { type: DataTypes.STRING(80), allowNull: true },
  delivered_at: { type: DataTypes.DATE, allowNull: true }
}, {
  tableName: 'email_notification_outbox',
  timestamps: true,
  underscored: true,
  indexes: [{ fields: ['status', 'next_attempt_at'] }, { fields: ['user_id', 'created_at'] }]
});
