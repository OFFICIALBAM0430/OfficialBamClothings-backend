'use strict';

module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.addColumn('financial_audit_logs', 'outbox_event_id', {
      type: Sequelize.UUID,
      allowNull: true,
      unique: true
    });

    await queryInterface.createTable('financial_audit_outbox', {
      id: { type: Sequelize.UUID, primaryKey: true, allowNull: false, defaultValue: Sequelize.literal('gen_random_uuid()') },
      admin_user_id: {
        type: Sequelize.BIGINT,
        allowNull: false,
        references: { model: 'users', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'RESTRICT'
      },
      action: { type: Sequelize.STRING(80), allowNull: false },
      entity_type: { type: Sequelize.STRING(40), allowNull: false },
      entity_id: { type: Sequelize.STRING(100), allowNull: false },
      outcome: { type: Sequelize.STRING(20), allowNull: false, defaultValue: 'SUCCESS' },
      metadata: { type: Sequelize.JSONB, allowNull: false, defaultValue: {} },
      ip_address: { type: Sequelize.STRING(64), allowNull: true },
      user_agent: { type: Sequelize.STRING(500), allowNull: true },
      status: { type: Sequelize.STRING(20), allowNull: false, defaultValue: 'PENDING' },
      attempts: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
      next_attempt_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('NOW') },
      last_error_code: { type: Sequelize.STRING(80), allowNull: true },
      delivered_at: { type: Sequelize.DATE, allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('NOW') },
      updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('NOW') }
    });
    await queryInterface.addIndex('financial_audit_outbox', ['status', 'next_attempt_at']);
    await queryInterface.addIndex('financial_audit_outbox', ['admin_user_id', 'created_at']);
  },

  async down(queryInterface) {
    await queryInterface.dropTable('financial_audit_outbox');
    await queryInterface.removeColumn('financial_audit_logs', 'outbox_event_id');
  }
};