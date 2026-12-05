'use strict';

module.exports = {
  async up(queryInterface) {
    // Move existing delivered orders that have not yet been released to the
    // new 48-hour window. Already-released orders remain unchanged.
    await queryInterface.sequelize.query(`
      UPDATE orders
      SET return_window_ends_at = delivered_at + INTERVAL '2 days'
      WHERE delivered_at IS NOT NULL
        AND EXISTS (
          SELECT 1 FROM merchant_releases mr
          WHERE mr.order_id = orders.id
        ) = FALSE
    `);
  },

  async down(queryInterface) {
    // Roll back the policy for orders that are still awaiting release.
    await queryInterface.sequelize.query(`
      UPDATE orders
      SET return_window_ends_at = delivered_at + INTERVAL '7 days'
      WHERE delivered_at IS NOT NULL
        AND EXISTS (
          SELECT 1 FROM merchant_releases mr
          WHERE mr.order_id = orders.id
        ) = FALSE
    `);
  }
};
