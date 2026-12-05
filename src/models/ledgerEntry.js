const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');
module.exports = sequelize.define('LedgerEntry', {
  id: { type: DataTypes.BIGINT, primaryKey: true, autoIncrement: true },
  transaction_id: { type: DataTypes.BIGINT, allowNull: false },
  account_id: { type: DataTypes.BIGINT, allowNull: false },
  entry_type: { type: DataTypes.STRING(10), allowNull: false },
  amount_minor: { type: DataTypes.BIGINT, allowNull: false, validate: { min: 1 } },
  created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW }
}, { tableName: 'ledger_entries', timestamps: false, underscored: true });