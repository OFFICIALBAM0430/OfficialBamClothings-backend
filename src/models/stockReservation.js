const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const StockReservation = sequelize.define('StockReservation', {
  id: {
    type: DataTypes.BIGINT,
    primaryKey: true,
    autoIncrement: true
  },
  inventory_id: {
    type: DataTypes.BIGINT,
    allowNull: false
  },
  quantity: {
    type: DataTypes.INTEGER,
    allowNull: false,
    validate: { min: 1 }
  },
  reference_type: {
    type: DataTypes.STRING(50),
    allowNull: false
  },
  reference_id: {
    type: DataTypes.STRING(100),
    allowNull: false
  },
  status: {
    type: DataTypes.STRING(30),
    allowNull: false,
    defaultValue: 'ACTIVE'
  },
  expires_at: {
    type: DataTypes.DATE,
    allowNull: true
  },
  released_at: {
    type: DataTypes.DATE,
    allowNull: true
  }
}, {
  tableName: 'stock_reservations',
  timestamps: true,
  underscored: true,
  indexes: [
    { fields: ['inventory_id', 'status'] },
    { fields: ['reference_type', 'reference_id'] },
    { fields: ['expires_at', 'status'] }
  ]
});

module.exports = StockReservation;
