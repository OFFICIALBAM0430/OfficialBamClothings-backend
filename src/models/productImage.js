const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');
const ProductImage = sequelize.define('ProductImage', {
  id: {
    type: DataTypes.BIGINT,
    primaryKey: true,
    autoIncrement: true
  },
  product_id: {
    type: DataTypes.BIGINT,
    allowNull: false
  },
  variant_id: {
    type: DataTypes.BIGINT,
    allowNull: true
  },
  image_url: {
    type: DataTypes.STRING(500),
    allowNull: false
  },
  cloudinary_public_id: {
    type: DataTypes.STRING(255),
    allowNull: true,
    unique: true
  },
  alt_text: {
    type: DataTypes.STRING(255),
    allowNull: true
  },
  display_order: {
    type: DataTypes.INTEGER,
    allowNull: false,
    defaultValue: 0
  },
  is_primary: {
    type: DataTypes.BOOLEAN,
    allowNull: false,
    defaultValue: false
  }
}, {
  tableName: 'product_images',
  timestamps: true,
  underscored: true
});
module.exports = ProductImage;
