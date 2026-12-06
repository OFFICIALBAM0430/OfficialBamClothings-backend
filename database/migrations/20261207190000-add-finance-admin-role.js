'use strict';

module.exports = {
  async up(queryInterface) {
    const [existing] = await queryInterface.sequelize.query(
      "SELECT id FROM roles WHERE name = 'FINANCE_ADMIN' LIMIT 1"
    );
    if (!existing.length) {
      await queryInterface.bulkInsert('roles', [{
        name: 'FINANCE_ADMIN',
        description: 'Restricted access to financial reconciliation, refunds and supplier payouts',
        created_at: new Date(),
        updated_at: new Date()
      }]);
    }
  },

  async down(queryInterface) {
    const [assigned] = await queryInterface.sequelize.query(
      "SELECT id FROM users WHERE role_id = (SELECT id FROM roles WHERE name = 'FINANCE_ADMIN') LIMIT 1"
    );
    if (assigned.length) {
      throw new Error('Cannot remove FINANCE_ADMIN while user accounts still have this role.');
    }
    await queryInterface.bulkDelete('roles', { name: 'FINANCE_ADMIN' });
  }
};
