const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');
const Address = sequelize.define('Address', {
  id: {
    type: DataTypes.BIGINT,
    primaryKey: true,
    autoIncrement: true
  },
  user_id: {
    type: DataTypes.BIGINT,
    allowNull: false
  },
  address_type: {
    type: DataTypes.STRING(30),
    allowNull: false,
    defaultValue: 'SHIPPING'
  },
  recipient_name: {
    type: DataTypes.STRING(150),
    allowNull: false
  },
  phone: {
    type: DataTypes.STRING(30),
    allowNull: false
  },
  country_code: {
    type: DataTypes.STRING(2),
    allowNull: false
  },
  country: {
    type: DataTypes.STRING(100),
    allowNull: false
  },
  state: {
    type: DataTypes.STRING(100),
    allowNull: false
  },
  city: {
    type: DataTypes.STRING(100),
    allowNull: false
  },
  postal_code: {
    type: DataTypes.STRING(20),
    allowNull: true
  },
  address_line_1: {
    type: DataTypes.STRING(255),
    allowNull: false
  },
  address_line_2: {
    type: DataTypes.STRING(255),
    allowNull: true
  },
  delivery_instructions: {
    type: DataTypes.TEXT,
    allowNull: true
  },
  is_default: {
    type: DataTypes.BOOLEAN,
    allowNull: false,
    defaultValue: false
  }
}, {
  tableName: 'addresses',
  timestamps: true,
  underscored: true
});
module.exports = Address;