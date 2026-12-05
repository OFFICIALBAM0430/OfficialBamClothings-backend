const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');
module.exports = sequelize.define('LedgerTransaction', {
  id: { type: DataTypes.BIGINT, primaryKey: true, autoIncrement: true },
  reference_type: { type: DataTypes.STRING(40), allowNull: false },
  reference_id: { type: DataTypes.STRING(120), allowNull: false },
  description: { type: DataTypes.STRING(500), allowNull: false },
  currency_code: { type: DataTypes.STRING(3), allowNull: false },
  status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'POSTED' }
}, { tableName: 'ledger_transactions', timestamps: true, underscored: true, indexes: [{ unique: true, fields: ['reference_type','reference_id'] }] });