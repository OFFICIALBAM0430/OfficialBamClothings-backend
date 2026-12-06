'use strict';

module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('api_rate_limit_counters', {
      key_hash: { type: Sequelize.STRING(64), primaryKey: true, allowNull: false },
      hits: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
      reset_at: { type: Sequelize.DATE, allowNull: false },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('NOW') },
      updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('NOW') }
    });
    await queryInterface.addIndex('api_rate_limit_counters', ['reset_at'], {
      name: 'api_rate_limit_counters_reset_at_idx'
    });
  },
  async down(queryInterface) {
    await queryInterface.dropTable('api_rate_limit_counters');
  }
};
