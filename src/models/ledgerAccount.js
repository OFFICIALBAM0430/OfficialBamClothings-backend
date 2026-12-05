const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');
module.exports = sequelize.define('LedgerAccount', {
  id: { type: DataTypes.BIGINT, primaryKey: true, autoIncrement: true },
  account_code: { type: DataTypes.STRING(80), allowNull: false, unique: true },
  account_name: { type: DataTypes.STRING(150), allowNull: false },
  account_type: { type: DataTypes.STRING(20), allowNull: false },
  currency_code: { type: DataTypes.STRING(3), allowNull: false },
  is_system: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true }
}, { tableName: 'ledger_accounts', timestamps: true, underscored: true });