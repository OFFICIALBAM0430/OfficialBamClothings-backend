'use strict';

module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('refund_reconciliation_events', {
      id: { type: Sequelize.BIGINT, primaryKey: true, autoIncrement: true, allowNull: false },
      refund_id: {
        type: Sequelize.BIGINT,
        allowNull: false,
        references: { model: 'refunds', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'RESTRICT'
      },
      admin_user_id: {
        type: Sequelize.BIGINT,
        allowNull: false,
        references: { model: 'users', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'RESTRICT'
      },
      action: { type: Sequelize.STRING(40), allowNull: false },
      outcome: { type: Sequelize.STRING(30), allowNull: false },
      provider_status: { type: Sequelize.STRING(40), allowNull: true },
      details: { type: Sequelize.TEXT, allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('NOW') },
      updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('NOW') }
    });
    await queryInterface.addIndex('refund_reconciliation_events', ['refund_id', 'created_at']);
    await queryInterface.addIndex('refund_reconciliation_events', ['admin_user_id', 'created_at']);
  },
  async down(queryInterface) {
    await queryInterface.dropTable('refund_reconciliation_events');
  }
};
