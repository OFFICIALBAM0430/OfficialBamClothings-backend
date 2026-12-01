const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');
const Product = sequelize.define('Product', {
  id: {
    type: DataTypes.BIGINT,
    primaryKey: true,
    autoIncrement: true
  },
  category_id: {
    type: DataTypes.BIGINT,
    allowNull: false
  },
  name: {
    type: DataTypes.STRING(200),
    allowNull: false
  },
  slug: {
    type: DataTypes.STRING(220),
    allowNull: false,
    unique: true
  },
  short_description: {
    type: DataTypes.STRING(500),
    allowNull: true
  },
  description: {
    type: DataTypes.TEXT,
    allowNull: true
  },
  collection_type: {
    type: DataTypes.STRING(30),
    allowNull: false
  },
  brand: {
    type: DataTypes.STRING(100),
    allowNull: true,
    defaultValue: 'OfficialBamClothings'
  },
  material: {
    type: DataTypes.STRING(255),
    allowNull: true
  },
  care_instructions: {
    type: DataTypes.TEXT,
    allowNull: true
  },
  status: {
    type: DataTypes.STRING(30),
    allowNull: false,
    defaultValue: 'DRAFT'
  },
  is_featured: {
    type: DataTypes.BOOLEAN,
    allowNull: false,
    defaultValue: false
  },
  published_at: {
    type: DataTypes.DATE,
    allowNull: true
  }
}, {
  tableName: 'products',
  timestamps: true,
  underscored: true
});
module.exports = Product;