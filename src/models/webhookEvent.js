'use strict';

const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

module.exports = sequelize.define('WebhookEvent', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  provider: { type: DataTypes.STRING(20), allowNull: false },
  event_type: { type: DataTypes.STRING(100), allowNull: false },
  event_key: { type: DataTypes.STRING(64), allowNull: false },
  payload_hash: { type: DataTypes.STRING(64), allowNull: false },
  payload: { type: DataTypes.JSONB, allowNull: false },
  status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'PENDING' },
  attempts: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
  next_attempt_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
  locked_until: { type: DataTypes.DATE, allowNull: true },
  lock_token: { type: DataTypes.UUID, allowNull: true },
  last_error_code: { type: DataTypes.STRING(80), allowNull: true },
  received_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
  processed_at: { type: DataTypes.DATE, allowNull: true }
}, {
  tableName: 'webhook_events',
  timestamps: true,
  underscored: true,
  indexes: [
    { unique: true, fields: ['provider', 'event_key'] },
    { fields: ['status', 'next_attempt_at'] },
    { fields: ['locked_until'] },
    { fields: ['provider', 'received_at'] }
  ]
});
