'use strict';

module.exports = {
  async up(queryInterface) {
    const now = new Date();
    await queryInterface.bulkInsert('roles', [
      { name: 'CUSTOMER', description: 'Registered storefront customer', created_at: now, updated_at: now },
      { name: 'ADMIN', description: 'Store operations administrator', created_at: now, updated_at: now },
      { name: 'SUPER_ADMIN', description: 'Full platform administrator', created_at: now, updated_at: now }
    ], {
      // Avoid duplicate role names if this seeder is safely rerun.
      ignoreDuplicates: true
    });
  },

  async down(queryInterface) {
    await queryInterface.bulkDelete('roles', {
      name: ['CUSTOMER', 'ADMIN', 'SUPER_ADMIN']
    });
  }
};
