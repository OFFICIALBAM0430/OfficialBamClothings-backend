'use strict';

module.exports = {
  async up(queryInterface, Sequelize) {
    const { DataTypes } = Sequelize;
    await queryInterface.addColumn('orders', 'delivered_at', {
      type: DataTypes.DATE,
      allowNull: true
    });
    await queryInterface.addColumn('orders', 'return_window_ends_at', {
      type: DataTypes.DATE,
      allowNull: true
    });
    await queryInterface.addColumn('orders', 'delivered_by', {
      type: DataTypes.BIGINT,
      allowNull: true,
      references: { model: 'users', key: 'id' },
      onUpdate: 'CASCADE',
      onDelete: 'SET NULL'
    });
    await queryInterface.addIndex('orders', ['fulfilment_status', 'return_window_ends_at'], {
      name: 'orders_return_window_due_idx'
    });
    await queryInterface.createTable('merchant_releases', {
      id: { type: DataTypes.BIGINT, primaryKey: true, autoIncrement: true, allowNull: false },
      order_id: { type: DataTypes.BIGINT, allowNull: false, unique: true, references: { model: 'orders', key: 'id' }, onUpdate: 'CASCADE', onDelete: 'RESTRICT' },
      amount_minor: { type: DataTypes.BIGINT, allowNull: false },
      currency_code: { type: DataTypes.STRING(3), allowNull: false },
      status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'RELEASED_TO_PAYABLE' },
      ledger_reference: { type: DataTypes.STRING(120), allowNull: false, unique: true },
      released_at: { type: DataTypes.DATE, allowNull: false },
      created_at: { type: DataTypes.DATE, allowNull: false },
      updated_at: { type: DataTypes.DATE, allowNull: false }
    });
    await queryInterface.addConstraint('merchant_releases', {
      fields: ['amount_minor'],
      type: 'check',
      where: { amount_minor: { [Sequelize.Op.gt]: 0 } },
      name: 'merchant_releases_amount_positive'
    });
  },

  async down(queryInterface) {
    await queryInterface.dropTable('merchant_releases');
    await queryInterface.removeIndex('orders', 'orders_return_window_due_idx');
    await queryInterface.removeColumn('orders', 'delivered_by');
    await queryInterface.removeColumn('orders', 'return_window_ends_at');
    await queryInterface.removeColumn('orders', 'delivered_at');
  }
};
