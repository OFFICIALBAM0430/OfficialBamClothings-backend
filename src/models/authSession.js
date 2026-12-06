const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const AuthSession = sequelize.define('AuthSession', {
  id: { type: DataTypes.UUID, primaryKey: true, allowNull: false },
  user_id: { type: DataTypes.BIGINT, allowNull: false },
  refresh_token_hash: { type: DataTypes.STRING(64), allowNull: false },
  expires_at: { type: DataTypes.DATE, allowNull: false },
  revoked_at: { type: DataTypes.DATE, allowNull: true },
  admin_mfa_verified_at: { type: DataTypes.DATE, allowNull: true },
  replaced_by_session_id: { type: DataTypes.UUID, allowNull: true }
}, {
  tableName: 'auth_sessions',
  timestamps: true,
  createdAt: 'created_at',
  updatedAt: false,
  underscored: true
});

module.exports = AuthSession;
