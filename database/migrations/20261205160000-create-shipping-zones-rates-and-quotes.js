'use strict';

module.exports = {
  async up(queryInterface, Sequelize) {
    const { DataTypes } = Sequelize;
    await queryInterface.createTable('shipping_zones', {
      id: { type: DataTypes.BIGINT, primaryKey: true, autoIncrement: true, allowNull: false },
      name: { type: DataTypes.STRING(120), allowNull: false, unique: true },
      country_codes: { type: DataTypes.JSONB, allowNull: false },
      is_active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
      created_at: { type: DataTypes.DATE, allowNull: false },
      updated_at: { type: DataTypes.DATE, allowNull: false }
    });
    await queryInterface.createTable('shipping_rates', {
      id: { type: DataTypes.BIGINT, primaryKey: true, autoIncrement: true, allowNull: false },
      zone_id: { type: DataTypes.BIGINT, allowNull: false, references: { model: 'shipping_zones', key: 'id' }, onUpdate: 'CASCADE', onDelete: 'CASCADE' },
      name: { type: DataTypes.STRING(120), allowNull: false },
      service_code: { type: DataTypes.STRING(50), allowNull: false },
      currency_code: { type: DataTypes.STRING(3), allowNull: false },
      flat_rate_minor: { type: DataTypes.BIGINT, allowNull: false },
      free_shipping_threshold_minor: { type: DataTypes.BIGINT, allowNull: true },
      min_delivery_days: { type: DataTypes.INTEGER, allowNull: false },
      max_delivery_days: { type: DataTypes.INTEGER, allowNull: false },
      is_active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
      created_at: { type: DataTypes.DATE, allowNull: false },
      updated_at: { type: DataTypes.DATE, allowNull: false }
    });
    await queryInterface.addConstraint('shipping_rates', {
      fields: ['flat_rate_minor'], type: 'check',
      where: { flat_rate_minor: { [Sequelize.Op.gte]: 0 } },
      name: 'shipping_rates_flat_rate_nonnegative'
    });
    await queryInterface.addConstraint('shipping_rates', {
      fields: ['min_delivery_days'], type: 'check',
      where: { min_delivery_days: { [Sequelize.Op.gt]: 0 } },
      name: 'shipping_rates_min_delivery_days_positive'
    });
    await queryInterface.addConstraint('shipping_rates', {
      fields: ['max_delivery_days'], type: 'check',
      where: { max_delivery_days: { [Sequelize.Op.gt]: 0 } },
      name: 'shipping_rates_max_delivery_days_positive'
    });
    await queryInterface.addIndex('shipping_rates', ['zone_id', 'currency_code', 'is_active']);
    await queryInterface.createTable('shipping_quotes', {
      id: { type: DataTypes.UUID, primaryKey: true, allowNull: false },
      user_id: { type: DataTypes.BIGINT, allowNull: false, references: { model: 'users', key: 'id' }, onUpdate: 'CASCADE', onDelete: 'CASCADE' },
      cart_id: { type: DataTypes.BIGINT, allowNull: false, references: { model: 'carts', key: 'id' }, onUpdate: 'CASCADE', onDelete: 'CASCADE' },
      shipping_rate_id: { type: DataTypes.BIGINT, allowNull: false, references: { model: 'shipping_rates', key: 'id' }, onUpdate: 'CASCADE', onDelete: 'RESTRICT' },
      shipping_address_id: { type: DataTypes.BIGINT, allowNull: false, references: { model: 'addresses', key: 'id' }, onUpdate: 'CASCADE', onDelete: 'RESTRICT' },
      currency_code: { type: DataTypes.STRING(3), allowNull: false },
      subtotal_minor: { type: DataTypes.BIGINT, allowNull: false },
      shipping_minor: { type: DataTypes.BIGINT, allowNull: false },
      expires_at: { type: DataTypes.DATE, allowNull: false },
      status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'ACTIVE' },
      created_at: { type: DataTypes.DATE, allowNull: false },
      updated_at: { type: DataTypes.DATE, allowNull: false }
    });
    await queryInterface.addIndex('shipping_quotes', ['user_id', 'cart_id', 'status']);
    await queryInterface.addIndex('shipping_quotes', ['expires_at', 'status']);
  },
  async down(queryInterface) {
    await queryInterface.dropTable('shipping_quotes');
    await queryInterface.dropTable('shipping_rates');
    await queryInterface.dropTable('shipping_zones');
  }
};