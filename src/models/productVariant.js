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
  price_minor: {
    type: DataTypes.BIGINT,
    allowNull: false,
    defaultValue: 0,
    validate: { min: 0 }
  },
  compare_at_price_minor: {
    type: DataTypes.BIGINT,
    allowNull: true,
    validate: { min: 0 }
  },
  currency_code: {
    type: DataTypes.STRING(3),
    allowNull: false,
    defaultValue: 'NGN',
    validate: { is: /^[A-Z]{3}$/ }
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