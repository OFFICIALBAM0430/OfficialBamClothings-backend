'use strict';

const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

module.exports = sequelize.define('Notification', {
  id: { type: DataTypes.BIGINT, primaryKey: true, autoIncrement: true },
  user_id: { type: DataTypes.BIGINT, allowNull: false },
  type: { type: DataTypes.STRING(60), allowNull: false },
  title: { type: DataTypes.STRING(160), allowNull: false },
  message: { type: DataTypes.STRING(1000), allowNull: false },
  data: { type: DataTypes.JSONB, allowNull: false, defaultValue: {} },
  read_at: { type: DataTypes.DATE, allowNull: true },
  dedupe_key: { type: DataTypes.STRING(180), allowNull: true, unique: true }
}, {
  tableName: 'notifications',
  timestamps: true,
  underscored: true,
  indexes: [
    { fields: ['user_id', 'created_at'] },
    { fields: ['user_id', 'read_at'] }
  ]
});