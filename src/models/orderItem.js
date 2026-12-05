const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');
module.exports = sequelize.define('OrderItem', {
  id: { type: DataTypes.BIGINT, primaryKey: true, autoIncrement: true },
  order_id: { type: DataTypes.BIGINT, allowNull: false },
  product_id: { type: DataTypes.BIGINT, allowNull: false },
  variant_id: { type: DataTypes.BIGINT, allowNull: false },
  inventory_id: { type: DataTypes.BIGINT, allowNull: false },
  stock_reservation_id: { type: DataTypes.BIGINT, allowNull: false },
  supplier_id: { type: DataTypes.BIGINT, allowNull: true },
  supplier_cost_minor: { type: DataTypes.BIGINT, allowNull: true },
  supplier_currency_code: { type: DataTypes.STRING(3), allowNull: true },
  product_name_snapshot: { type: DataTypes.STRING(200), allowNull: false },
  sku_snapshot: { type: DataTypes.STRING(100), allowNull: false },
  size_snapshot: { type: DataTypes.STRING(50), allowNull: true },
  color_snapshot: { type: DataTypes.STRING(80), allowNull: true },
  fulfilment_source: { type: DataTypes.STRING(30), allowNull: false },
  quantity: { type: DataTypes.INTEGER, allowNull: false },
  unit_price_minor: { type: DataTypes.BIGINT, allowNull: false },
  line_total_minor: { type: DataTypes.BIGINT, allowNull: false }
}, { tableName: 'order_items', timestamps: true, underscored: true });