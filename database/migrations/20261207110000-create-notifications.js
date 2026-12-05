'use strict';

module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('notifications', {
      id: { type: Sequelize.BIGINT, primaryKey: true, autoIncrement: true, allowNull: false },
      user_id: {
        type: Sequelize.BIGINT,
        allowNull: false,
        references: { model: 'users', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'CASCADE'
      },
      type: { type: Sequelize.STRING(60), allowNull: false },
      title: { type: Sequelize.STRING(160), allowNull: false },
      message: { type: Sequelize.STRING(1000), allowNull: false },
      data: { type: Sequelize.JSONB, allowNull: false, defaultValue: {} },
      read_at: { type: Sequelize.DATE, allowNull: true },
      dedupe_key: { type: Sequelize.STRING(180), allowNull: true, unique: true },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('NOW') },
      updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('NOW') }
    });
    await queryInterface.addIndex('notifications', ['user_id', 'created_at']);
    await queryInterface.addIndex('notifications', ['user_id', 'read_at']);
  },

  async down(queryInterface) {
    await queryInterface.dropTable('notifications');
  }
};