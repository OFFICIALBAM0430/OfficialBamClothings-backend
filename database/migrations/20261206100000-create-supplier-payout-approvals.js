'use strict';

module.exports = {
  async up(queryInterface, Sequelize) {
    const { DataTypes } = Sequelize;
    await queryInterface.addColumn('order_items', 'supplier_cost_minor', {
      type: DataTypes.BIGINT,
      allowNull: true
    });
    await queryInterface.addColumn('order_items', 'supplier_currency_code', {
      type: DataTypes.STRING(3),
      allowNull: true
    });
    await queryInterface.createTable('supplier_payouts', {
      id: { type: DataTypes.BIGINT, primaryKey: true, autoIncrement: true, allowNull: false },
      payout_reference: { type: DataTypes.STRING(100), allowNull: false, unique: true },
      order_id: { type: DataTypes.BIGINT, allowNull: false, references: { model: 'orders', key: 'id' }, onUpdate: 'CASCADE', onDelete: 'RESTRICT' },
      supplier_id: { type: DataTypes.BIGINT, allowNull: false, references: { model: 'suppliers', key: 'id' }, onUpdate: 'CASCADE', onDelete: 'RESTRICT' },
      amount_minor: { type: DataTypes.BIGINT, allowNull: false },
      currency_code: { type: DataTypes.STRING(3), allowNull: false },
      status: { type: DataTypes.STRING(32), allowNull: false, defaultValue: 'PENDING_APPROVAL' },
      requested_by: { type: DataTypes.BIGINT, allowNull: false, references: { model: 'users', key: 'id' }, onUpdate: 'CASCADE', onDelete: 'RESTRICT' },
      approved_by: { type: DataTypes.BIGINT, allowNull: true, references: { model: 'users', key: 'id' }, onUpdate: 'CASCADE', onDelete: 'SET NULL' },
      rejected_by: { type: DataTypes.BIGINT, allowNull: true, references: { model: 'users', key: 'id' }, onUpdate: 'CASCADE', onDelete: 'SET NULL' },
      approval_note: { type: DataTypes.STRING(1000), allowNull: true },
      rejection_reason: { type: DataTypes.STRING(1000), allowNull: true },
      approved_at: { type: DataTypes.DATE, allowNull: true },
      rejected_at: { type: DataTypes.DATE, allowNull: true },
      cancelled_at: { type: DataTypes.DATE, allowNull: true },
      cancellation_reason: { type: DataTypes.STRING(1000), allowNull: true },
      created_at: { type: DataTypes.DATE, allowNull: false },
      updated_at: { type: DataTypes.DATE, allowNull: false }
    });
    await queryInterface.addConstraint('supplier_payouts', {
      fields: ['amount_minor'], type: 'check',
      where: { amount_minor: { [Sequelize.Op.gt]: 0 } },
      name: 'supplier_payouts_amount_positive'
    });
    await queryInterface.addIndex('supplier_payouts', ['order_id', 'supplier_id'], {
      unique: true, name: 'supplier_payouts_order_supplier_unique'
    });
    await queryInterface.addIndex('supplier_payouts', ['status', 'created_at'], {
      name: 'supplier_payouts_status_created_idx'
    });
  },

  async down(queryInterface) {
    await queryInterface.dropTable('supplier_payouts');
    await queryInterface.removeColumn('order_items', 'supplier_currency_code');
    await queryInterface.removeColumn('order_items', 'supplier_cost_minor');
  }
};
