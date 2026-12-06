'use strict';

module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('coupons', {
      id: { type: Sequelize.BIGINT, primaryKey: true, autoIncrement: true, allowNull: false },
      code: { type: Sequelize.STRING(40), allowNull: false, unique: true },
      discount_type: { type: Sequelize.STRING(20), allowNull: false },
      discount_value: { type: Sequelize.BIGINT, allowNull: false },
      currency_code: { type: Sequelize.STRING(3), allowNull: true },
      min_subtotal_minor: { type: Sequelize.BIGINT, allowNull: false, defaultValue: 0 },
      max_discount_minor: { type: Sequelize.BIGINT, allowNull: true },
      starts_at: { type: Sequelize.DATE, allowNull: true },
      expires_at: { type: Sequelize.DATE, allowNull: true },
      usage_limit: { type: Sequelize.INTEGER, allowNull: true },
      usage_count: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
      per_user_limit: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 1 },
      is_active: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: true },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') },
      updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') }
    });
    await queryInterface.createTable('coupon_redemptions', {
      id: { type: Sequelize.BIGINT, primaryKey: true, autoIncrement: true, allowNull: false },
      coupon_id: { type: Sequelize.BIGINT, allowNull: false, references: { model: 'coupons', key: 'id' }, onUpdate: 'CASCADE', onDelete: 'RESTRICT' },
      user_id: { type: Sequelize.BIGINT, allowNull: false, references: { model: 'users', key: 'id' }, onUpdate: 'CASCADE', onDelete: 'RESTRICT' },
      order_id: { type: Sequelize.BIGINT, allowNull: false, unique: true, references: { model: 'orders', key: 'id' }, onUpdate: 'CASCADE', onDelete: 'RESTRICT' },
      discount_minor: { type: Sequelize.BIGINT, allowNull: false },
      currency_code: { type: Sequelize.STRING(3), allowNull: false },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') },
      updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') }
    });
    await queryInterface.addIndex('coupon_redemptions', ['coupon_id', 'user_id']);
    await queryInterface.addColumn('orders', 'coupon_code', { type: Sequelize.STRING(40), allowNull: true });
  },
  async down(queryInterface) {
    await queryInterface.removeColumn('orders', 'coupon_code');
    await queryInterface.dropTable('coupon_redemptions');
    await queryInterface.dropTable('coupons');
  }
};
