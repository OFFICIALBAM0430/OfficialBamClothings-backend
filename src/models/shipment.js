'use strict';

const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

module.exports = sequelize.define('Shipment', {
  id: { type: DataTypes.BIGINT, primaryKey: true, autoIncrement: true },
  order_id: { type: DataTypes.BIGINT, allowNull: false },
  carrier_slug: { type: DataTypes.STRING(100), allowNull: false },
  carrier_name: { type: DataTypes.STRING(150), allowNull: true },
  tracking_number: { type: DataTypes.STRING(180), allowNull: false },
  provider: { type: DataTypes.STRING(30), allowNull: false, defaultValue: 'AFTERSHIP' },
  provider_tracking_id: { type: DataTypes.STRING(128), allowNull: true, unique: true },
  tracking_url: { type: DataTypes.TEXT, allowNull: true },
  status: { type: DataTypes.STRING(30), allowNull: false, defaultValue: 'REGISTERING' },
  estimated_delivery_at: { type: DataTypes.DATE, allowNull: true },
  delivered_at: { type: DataTypes.DATE, allowNull: true },
  last_event_at: { type: DataTypes.DATE, allowNull: true },
  latest_event: { type: DataTypes.JSONB, allowNull: true },
  created_by: { type: DataTypes.BIGINT, allowNull: true }
}, { tableName: 'shipments', timestamps: true, underscored: true });
