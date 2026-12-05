'use strict';

module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('financial_audit_logs', {
      id: { type: Sequelize.BIGINT, primaryKey: true, autoIncrement: true, allowNull: false },
      admin_user_id: {
        type: Sequelize.BIGINT, allowNull: false,
        references: { model: 'users', key: 'id' }, onUpdate: 'CASCADE', onDelete: 'RESTRICT'
      },
      action: { type: Sequelize.STRING(80), allowNull: false },
      entity_type: { type: Sequelize.STRING(40), allowNull: false },
      entity_id: { type: Sequelize.STRING(100), allowNull: false },
      outcome: { type: Sequelize.STRING(20), allowNull: false, defaultValue: 'SUCCESS' },
      metadata: { type: Sequelize.JSONB, allowNull: false, defaultValue: {} },
      ip_address: { type: Sequelize.STRING(64), allowNull: true },
      user_agent: { type: Sequelize.STRING(500), allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('NOW') },
      updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('NOW') }
    });
    await queryInterface.addIndex('financial_audit_logs', ['created_at']);
    await queryInterface.addIndex('financial_audit_logs', ['admin_user_id', 'created_at']);
    await queryInterface.addIndex('financial_audit_logs', ['entity_type', 'entity_id', 'created_at']);
    await queryInterface.addIndex('financial_audit_logs', ['action', 'created_at']);
  },
  async down(queryInterface) {
    await queryInterface.dropTable('financial_audit_logs');
  }
};
