'use strict';

module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('operational_alert_states', {
      event_key: { type: Sequelize.STRING(80), primaryKey: true, allowNull: false },
      last_sent_at: { type: Sequelize.DATE, allowNull: true },
      lease_token: { type: Sequelize.UUID, allowNull: true },
      locked_until: { type: Sequelize.DATE, allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('NOW') },
      updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('NOW') }
    });
    await queryInterface.addIndex('operational_alert_states', ['locked_until'], {
      name: 'operational_alert_states_locked_until_idx'
    });
  },
  async down(queryInterface) {
    await queryInterface.dropTable('operational_alert_states');
  }
};
