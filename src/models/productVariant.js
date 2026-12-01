const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');
const ProductVariant = sequelize.define('ProductVariant', {
  id: {
    type: DataTypes.BIGINT,
    primaryKey: true,
    autoIncrement: true
  },
  product_id: {
    type: DataTypes.BIGINT,
    allowNull: false
  },
  sku: {
    type: DataTypes.STRING(100),
    allowNull: false,
    unique: true
  },
  barcode: {
    type: DataTypes.STRING(100),
    allowNull: true,
    unique: true
  },
  size: {
    type: DataTypes.STRING(50),
    allowNull: true
  },
  color: {
    type: DataTypes.STRING(80),
    allowNull: true
  },
  attributes: {
    type: DataTypes.JSONB,
    allowNull: false,
    defaultValue: {}
  },
  status: {
    type: DataTypes.STRING(30),
    allowNull: false,
    defaultValue: 'ACTIVE'
  }
}, {
  tableName: 'product_variants',
  timestamps: true,
  underscored: true
});
module.exports = ProductVariant;