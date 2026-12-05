const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');
module.exports = sequelize.define('Cart', {
  id: { type: DataTypes.BIGINT, primaryKey: true, autoIncrement: true },
  user_id: { type: DataTypes.BIGINT, allowNull: false, unique: true },
  currency_code: { type: DataTypes.STRING(3), allowNull: true },
  status: { type: DataTypes.STRING(30), allowNull: false, defaultValue: 'ACTIVE' }
}, { tableName: 'carts', timestamps: true, underscored: true });