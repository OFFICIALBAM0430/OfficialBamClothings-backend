'use strict';

module.exports = {
  async up(queryInterface, Sequelize) {
    const { DataTypes } = Sequelize;
    await queryInterface.addColumn('supplier_payouts', 'transfer_reference', {
      type: DataTypes.STRING(50), allowNull: true, unique: true
    });
    await queryInterface.addColumn('supplier_payouts', 'transfer_code', {
      type: DataTypes.STRING(100), allowNull: true
    });
    await queryInterface.addColumn('supplier_payouts', 'transfer_provider_id', {
      type: DataTypes.STRING(100), allowNull: true
    });
    await queryInterface.addColumn('supplier_payouts', 'transfer_status', {
      type: DataTypes.STRING(30), allowNull: true
    });
    await queryInterface.addColumn('supplier_payouts', 'transfer_initiated_by', {
      type: DataTypes.BIGINT, allowNull: true,
      references: { model: 'users', key: 'id' }, onUpdate: 'CASCADE', onDelete: 'SET NULL'
    });
    await queryInterface.addColumn('supplier_payouts', 'transfer_initiated_at', {
      type: DataTypes.DATE, allowNull: true
    });
    await queryInterface.addColumn('supplier_payouts', 'transfer_completed_at', {
      type: DataTypes.DATE, allowNull: true
    });
    await queryInterface.addColumn('supplier_payouts', 'transfer_failure_reason', {
      type: DataTypes.STRING(1000), allowNull: true
    });
    await queryInterface.addIndex('supplier_payouts', ['transfer_status', 'updated_at'], {
      name: 'supplier_payouts_transfer_status_updated_idx'
    });
  },

  async down(queryInterface) {
    await queryInterface.removeIndex('supplier_payouts', 'supplier_payouts_transfer_status_updated_idx');
    await queryInterface.removeColumn('supplier_payouts', 'transfer_failure_reason');
    await queryInterface.removeColumn('supplier_payouts', 'transfer_completed_at');
    await queryInterface.removeColumn('supplier_payouts', 'transfer_initiated_at');
    await queryInterface.removeColumn('supplier_payouts', 'transfer_initiated_by');
    await queryInterface.removeColumn('supplier_payouts', 'transfer_status');
    await queryInterface.removeColumn('supplier_payouts', 'transfer_provider_id');
    await queryInterface.removeColumn('supplier_payouts', 'transfer_code');
    await queryInterface.removeColumn('supplier_payouts', 'transfer_reference');
  }
};
