'use strict';

const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

module.exports = sequelize.define('AdminMfaCredential', {
  id: { type: DataTypes.BIGINT, primaryKey: true, autoIncrement: true },
  user_id: { type: DataTypes.BIGINT, allowNull: false, unique: true },
  secret_ciphertext: { type: DataTypes.TEXT, allowNull: false },
  secret_nonce: { type: DataTypes.STRING(24), allowNull: false },
  secret_auth_tag: { type: DataTypes.STRING(32), allowNull: false },
  enabled_at: { type: DataTypes.DATE, allowNull: true },
  pending_expires_at: { type: DataTypes.DATE, allowNull: true },
  last_used_step: { type: DataTypes.BIGINT, allowNull: true }
}, {
  tableName: 'admin_mfa_credentials',
  timestamps: true,
  createdAt: 'created_at',
  updatedAt: 'updated_at',
  underscored: true
});
