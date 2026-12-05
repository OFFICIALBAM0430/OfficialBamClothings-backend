const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const Inventory = sequelize.define('Inventory', {
  id: {
    type: DataTypes.BIGINT,
    primaryKey: true,
    autoIncrement: true
  },
  variant_id: {
    type: DataTypes.BIGINT,
    allowNull: false
  },
  location_id: {
    type: DataTypes.BIGINT,
    allowNull: false
  },
  supplier_id: {
    type: DataTypes.BIGINT,
    allowNull: true
  },
  quantity_on_hand: {
    type: DataTypes.INTEGER,
    allowNull: false,
    defaultValue: 0,
    validate: { min: 0 }
  },
  quantity_reserved: {
    type: DataTypes.INTEGER,
    allowNull: false,
    defaultValue: 0,
    validate: { min: 0 }
  },
  reorder_level: {
    type: DataTypes.INTEGER,
    allowNull: false,
    defaultValue: 0,
    validate: { min: 0 }
  },
  last_counted_at: {
    type: DataTypes.DATE,
    allowNull: true
  }
}, {
  tableName: 'inventory',
  timestamps: true,
  underscored: true
});

module.exports = Inventory;
