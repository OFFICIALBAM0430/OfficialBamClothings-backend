'use strict';

module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('admin_mfa_credentials', {
      id: { type: Sequelize.BIGINT, primaryKey: true, autoIncrement: true, allowNull: false },
      user_id: {
        type: Sequelize.BIGINT,
        allowNull: false,
        unique: true,
        references: { model: 'users', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'CASCADE'
      },
      secret_ciphertext: { type: Sequelize.TEXT, allowNull: false },
      secret_nonce: { type: Sequelize.STRING(24), allowNull: false },
      secret_auth_tag: { type: Sequelize.STRING(32), allowNull: false },
      enabled_at: { type: Sequelize.DATE, allowNull: true },
      pending_expires_at: { type: Sequelize.DATE, allowNull: true },
      last_used_step: { type: Sequelize.BIGINT, allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') },
      updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') }
    });
    await queryInterface.addColumn('auth_sessions', 'admin_mfa_verified_at', {
      type: Sequelize.DATE,
      allowNull: true
    });
  },

  async down(queryInterface) {
    await queryInterface.removeColumn('auth_sessions', 'admin_mfa_verified_at');
    await queryInterface.dropTable('admin_mfa_credentials');
  }
};
