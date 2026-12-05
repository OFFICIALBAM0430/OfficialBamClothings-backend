const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');
module.exports = sequelize.define('CartItem', {
  id: { type: DataTypes.BIGINT, primaryKey: true, autoIncrement: true },
  cart_id: { type: DataTypes.BIGINT, allowNull: false },
  variant_id: { type: DataTypes.BIGINT, allowNull: false },
  quantity: { type: DataTypes.INTEGER, allowNull: false, validate: { min: 1 } }
}, { tableName: 'cart_items', timestamps: true, underscored: true, indexes: [{ unique: true, fields: ['cart_id','variant_id'] }] });