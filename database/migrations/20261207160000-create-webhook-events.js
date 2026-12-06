'use strict';

module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('webhook_events', {
      id: { type: Sequelize.UUID, primaryKey: true, allowNull: false, defaultValue: Sequelize.literal('gen_random_uuid()') },
      provider: { type: Sequelize.STRING(20), allowNull: false },
      event_type: { type: Sequelize.STRING(100), allowNull: false },
      event_key: { type: Sequelize.STRING(64), allowNull: false },
      payload_hash: { type: Sequelize.STRING(64), allowNull: false },
      payload: { type: Sequelize.JSONB, allowNull: false },
      status: { type: Sequelize.STRING(20), allowNull: false, defaultValue: 'PENDING' },
      attempts: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
      next_attempt_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('NOW') },
      locked_until: { type: Sequelize.DATE, allowNull: true },
      lock_token: { type: Sequelize.UUID, allowNull: true },
      last_error_code: { type: Sequelize.STRING(80), allowNull: true },
      received_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('NOW') },
      processed_at: { type: Sequelize.DATE, allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('NOW') },
      updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('NOW') }
    });
    await queryInterface.addConstraint('webhook_events', {
      fields: ['provider', 'event_key'],
      type: 'unique',
      name: 'webhook_events_provider_event_key_unique'
    });
    await queryInterface.addIndex('webhook_events', ['status', 'next_attempt_at'], { name: 'webhook_events_status_next_attempt_idx' });
    await queryInterface.addIndex('webhook_events', ['locked_until'], { name: 'webhook_events_locked_until_idx' });
    await queryInterface.addIndex('webhook_events', ['provider', 'received_at'], { name: 'webhook_events_provider_received_idx' });
  },
  async down(queryInterface) {
    await queryInterface.dropTable('webhook_events');
  }
};
