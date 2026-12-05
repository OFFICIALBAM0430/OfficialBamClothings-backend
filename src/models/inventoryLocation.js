const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const InventoryLocation = sequelize.define('InventoryLocation', {
  id: {
    type: DataTypes.BIGINT,
    primaryKey: true,
    autoIncrement: true
  },
  supplier_id: {
    type: DataTypes.BIGINT,
    allowNull: true
  },
  name: {
    type: DataTypes.STRING(150),
    allowNull: false
  },
  location_type: {
    type: DataTypes.STRING(30),
    allowNull: false,
    defaultValue: 'OWN_WAREHOUSE'
  },
  country_code: {
    type: DataTypes.STRING(2),
    allowNull: true
  },
  country: {
    type: DataTypes.STRING(100),
    allowNull: true
  },
  state: {
    type: DataTypes.STRING(100),
    allowNull: true
  },
  city: {
    type: DataTypes.STRING(100),
    allowNull: true
  },
  address: {
    type: DataTypes.TEXT,
    allowNull: true
  },
  is_active: {
    type: DataTypes.BOOLEAN,
    allowNull: false,
    defaultValue: true
  }
}, {
  tableName: 'inventory_locations',
  timestamps: true,
  underscored: true,
  indexes: [
    { fields: ['supplier_id'] },
    { fields: ['location_type', 'is_active'] }
  ]
});

module.exports = InventoryLocation;
