'use strict';

const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

module.exports = sequelize.define('WishlistItem', {
  id: { type: DataTypes.BIGINT, primaryKey: true, autoIncrement: true },
  user_id: { type: DataTypes.BIGINT, allowNull: false },
  product_id: { type: DataTypes.BIGINT, allowNull: false }
}, {
  tableName: 'wishlist_items',
  timestamps: true,
  underscored: true,
  indexes: [{ unique: true, fields: ['user_id', 'product_id'] }]
});
