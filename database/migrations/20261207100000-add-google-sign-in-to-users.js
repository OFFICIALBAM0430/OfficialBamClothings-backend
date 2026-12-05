'use strict';

module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.addColumn('users', 'google_id', {
      type: Sequelize.STRING(255),
      allowNull: true,
      unique: true
    });
    await queryInterface.changeColumn('users', 'password_hash', {
      type: Sequelize.STRING(255),
      allowNull: true
    });
    await queryInterface.addIndex('users', ['google_id'], {
      unique: true,
      name: 'users_google_id_unique'
    });
  },

  async down(queryInterface) {
    await queryInterface.removeIndex('users', 'users_google_id_unique');
    await queryInterface.removeColumn('users', 'google_id');
    // Keep password_hash nullable so Google-only accounts are not made invalid.
  }
};