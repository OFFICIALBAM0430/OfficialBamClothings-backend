'use strict';

const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

module.exports = sequelize.define('ShipmentCheckpoint', {
  id: { type: DataTypes.BIGINT, primaryKey: true, autoIncrement: true },
  shipment_id: { type: DataTypes.BIGINT, allowNull: false },
  provider_event_hash: { type: DataTypes.STRING(128), allowNull: false },
  status: { type: DataTypes.STRING(30), allowNull: false },
  message: { type: DataTypes.TEXT, allowNull: true },
  location: { type: DataTypes.STRING(300), allowNull: true },
  city: { type: DataTypes.STRING(120), allowNull: true },
  state: { type: DataTypes.STRING(120), allowNull: true },
  country_code: { type: DataTypes.STRING(3), allowNull: true },
  checkpoint_at: { type: DataTypes.DATE, allowNull: false },
  raw_event: { type: DataTypes.JSONB, allowNull: true }
}, { tableName: 'shipment_checkpoints', timestamps: true, underscored: true });
