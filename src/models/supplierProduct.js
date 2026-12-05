const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const SupplierProduct = sequelize.define('SupplierProduct', {
  id: {
    type: DataTypes.BIGINT,
    primaryKey: true,
    autoIncrement: true
  },
  supplier_id: {
    type: DataTypes.BIGINT,
    allowNull: false
  },
  variant_id: {
    type: DataTypes.BIGINT,
    allowNull: false
  },
  supplier_sku: {
    type: DataTypes.STRING(100),
    allowNull: true
  },
  supplier_cost_minor: {
    type: DataTypes.BIGINT,
    allowNull: true,
    validate: { min: 0 }
  },
  currency_code: {
    type: DataTypes.STRING(3),
    allowNull: true
  },
  estimated_lead_time_days: {
    type: DataTypes.INTEGER,
    allowNull: true,
    validate: { min: 0 }
  },
  is_active: {
    type: DataTypes.BOOLEAN,
    allowNull: false,
    defaultValue: true
  },
  last_stock_check_at: {
    type: DataTypes.DATE,
    allowNull: true
  }
}, {
  tableName: 'supplier_products',
  timestamps: true,
  underscored: true,
  indexes: [
    {
      unique: true,
      fields: ['supplier_id', 'variant_id']
    },
    {
      fields: ['variant_id', 'is_active']
    }
  ]
});

module.exports = SupplierProduct;
