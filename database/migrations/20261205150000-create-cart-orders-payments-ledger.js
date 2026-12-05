'use strict';

module.exports = {
  async up(queryInterface, Sequelize) {
    const { DataTypes } = Sequelize;

    await queryInterface.createTable('carts', {
      id: { type: DataTypes.BIGINT, primaryKey: true, autoIncrement: true, allowNull: false },
      user_id: { type: DataTypes.BIGINT, allowNull: false, unique: true, references: { model: 'users', key: 'id' }, onUpdate: 'CASCADE', onDelete: 'CASCADE' },
      currency_code: { type: DataTypes.STRING(3), allowNull: true },
      status: { type: DataTypes.STRING(30), allowNull: false, defaultValue: 'ACTIVE' },
      created_at: { type: DataTypes.DATE, allowNull: false },
      updated_at: { type: DataTypes.DATE, allowNull: false }
    });

    await queryInterface.createTable('cart_items', {
      id: { type: DataTypes.BIGINT, primaryKey: true, autoIncrement: true, allowNull: false },
      cart_id: { type: DataTypes.BIGINT, allowNull: false, references: { model: 'carts', key: 'id' }, onUpdate: 'CASCADE', onDelete: 'CASCADE' },
      variant_id: { type: DataTypes.BIGINT, allowNull: false, references: { model: 'product_variants', key: 'id' }, onUpdate: 'CASCADE', onDelete: 'RESTRICT' },
      quantity: { type: DataTypes.INTEGER, allowNull: false },
      created_at: { type: DataTypes.DATE, allowNull: false },
      updated_at: { type: DataTypes.DATE, allowNull: false }
    });
    await queryInterface.addConstraint('cart_items', { fields: ['cart_id', 'variant_id'], type: 'unique', name: 'cart_items_cart_variant_unique' });
    await queryInterface.addConstraint('cart_items', { fields: ['quantity'], type: 'check', where: { quantity: { [Sequelize.Op.gt]: 0 } }, name: 'cart_items_quantity_positive' });

    await queryInterface.createTable('orders', {
      id: { type: DataTypes.BIGINT, primaryKey: true, autoIncrement: true, allowNull: false },
      order_number: { type: DataTypes.STRING(40), allowNull: false, unique: true },
      user_id: { type: DataTypes.BIGINT, allowNull: false, references: { model: 'users', key: 'id' }, onUpdate: 'CASCADE', onDelete: 'RESTRICT' },
      shipping_address: { type: DataTypes.JSONB, allowNull: false },
      billing_address: { type: DataTypes.JSONB, allowNull: true },
      currency_code: { type: DataTypes.STRING(3), allowNull: false },
      subtotal_minor: { type: DataTypes.BIGINT, allowNull: false },
      shipping_minor: { type: DataTypes.BIGINT, allowNull: false, defaultValue: 0 },
      discount_minor: { type: DataTypes.BIGINT, allowNull: false, defaultValue: 0 },
      total_minor: { type: DataTypes.BIGINT, allowNull: false },
      order_status: { type: DataTypes.STRING(30), allowNull: false, defaultValue: 'PENDING_PAYMENT' },
      payment_status: { type: DataTypes.STRING(30), allowNull: false, defaultValue: 'UNPAID' },
      fulfilment_status: { type: DataTypes.STRING(30), allowNull: false, defaultValue: 'UNFULFILLED' },
      reservation_expires_at: { type: DataTypes.DATE, allowNull: false },
      idempotency_key: { type: DataTypes.STRING(100), allowNull: false },
      created_at: { type: DataTypes.DATE, allowNull: false },
      updated_at: { type: DataTypes.DATE, allowNull: false }
    });
    await queryInterface.addConstraint('orders', { fields: ['user_id', 'idempotency_key'], type: 'unique', name: 'orders_user_idempotency_unique' });

    await queryInterface.createTable('order_items', {
      id: { type: DataTypes.BIGINT, primaryKey: true, autoIncrement: true, allowNull: false },
      order_id: { type: DataTypes.BIGINT, allowNull: false, references: { model: 'orders', key: 'id' }, onUpdate: 'CASCADE', onDelete: 'CASCADE' },
      product_id: { type: DataTypes.BIGINT, allowNull: false, references: { model: 'products', key: 'id' }, onUpdate: 'CASCADE', onDelete: 'RESTRICT' },
      variant_id: { type: DataTypes.BIGINT, allowNull: false, references: { model: 'product_variants', key: 'id' }, onUpdate: 'CASCADE', onDelete: 'RESTRICT' },
      inventory_id: { type: DataTypes.BIGINT, allowNull: false, references: { model: 'inventory', key: 'id' }, onUpdate: 'CASCADE', onDelete: 'RESTRICT' },
      stock_reservation_id: { type: DataTypes.BIGINT, allowNull: false, references: { model: 'stock_reservations', key: 'id' }, onUpdate: 'CASCADE', onDelete: 'RESTRICT' },
      supplier_id: { type: DataTypes.BIGINT, allowNull: true, references: { model: 'suppliers', key: 'id' }, onUpdate: 'CASCADE', onDelete: 'RESTRICT' },
      product_name_snapshot: { type: DataTypes.STRING(200), allowNull: false },
      sku_snapshot: { type: DataTypes.STRING(100), allowNull: false },
      size_snapshot: { type: DataTypes.STRING(50), allowNull: true },
      color_snapshot: { type: DataTypes.STRING(80), allowNull: true },
      fulfilment_source: { type: DataTypes.STRING(30), allowNull: false },
      quantity: { type: DataTypes.INTEGER, allowNull: false },
      unit_price_minor: { type: DataTypes.BIGINT, allowNull: false },
      line_total_minor: { type: DataTypes.BIGINT, allowNull: false },
      created_at: { type: DataTypes.DATE, allowNull: false },
      updated_at: { type: DataTypes.DATE, allowNull: false }
    });

    await queryInterface.createTable('payments', {
      id: { type: DataTypes.BIGINT, primaryKey: true, autoIncrement: true, allowNull: false },
      order_id: { type: DataTypes.BIGINT, allowNull: false, references: { model: 'orders', key: 'id' }, onUpdate: 'CASCADE', onDelete: 'RESTRICT' },
      provider: { type: DataTypes.STRING(30), allowNull: false },
      provider_reference: { type: DataTypes.STRING(120), allowNull: true, unique: true },
      amount_minor: { type: DataTypes.BIGINT, allowNull: false },
      currency_code: { type: DataTypes.STRING(3), allowNull: false },
      status: { type: DataTypes.STRING(30), allowNull: false, defaultValue: 'INITIATED' },
      verified_at: { type: DataTypes.DATE, allowNull: true },
      raw_response: { type: DataTypes.JSONB, allowNull: true },
      created_at: { type: DataTypes.DATE, allowNull: false },
      updated_at: { type: DataTypes.DATE, allowNull: false }
    });

    await queryInterface.createTable('refunds', {
      id: { type: DataTypes.BIGINT, primaryKey: true, autoIncrement: true, allowNull: false },
      order_id: { type: DataTypes.BIGINT, allowNull: false, references: { model: 'orders', key: 'id' }, onUpdate: 'CASCADE', onDelete: 'RESTRICT' },
      payment_id: { type: DataTypes.BIGINT, allowNull: false, references: { model: 'payments', key: 'id' }, onUpdate: 'CASCADE', onDelete: 'RESTRICT' },
      amount_minor: { type: DataTypes.BIGINT, allowNull: false },
      currency_code: { type: DataTypes.STRING(3), allowNull: false },
      reason: { type: DataTypes.STRING(500), allowNull: false },
      status: { type: DataTypes.STRING(30), allowNull: false, defaultValue: 'PENDING' },
      provider_reference: { type: DataTypes.STRING(120), allowNull: true, unique: true },
      processed_at: { type: DataTypes.DATE, allowNull: true },
      created_at: { type: DataTypes.DATE, allowNull: false },
      updated_at: { type: DataTypes.DATE, allowNull: false }
    });

    await queryInterface.createTable('ledger_accounts', {
      id: { type: DataTypes.BIGINT, primaryKey: true, autoIncrement: true, allowNull: false },
      account_code: { type: DataTypes.STRING(80), allowNull: false, unique: true },
      account_name: { type: DataTypes.STRING(150), allowNull: false },
      account_type: { type: DataTypes.STRING(20), allowNull: false },
      currency_code: { type: DataTypes.STRING(3), allowNull: false },
      is_system: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
      created_at: { type: DataTypes.DATE, allowNull: false },
      updated_at: { type: DataTypes.DATE, allowNull: false }
    });

    await queryInterface.createTable('ledger_transactions', {
      id: { type: DataTypes.BIGINT, primaryKey: true, autoIncrement: true, allowNull: false },
      reference_type: { type: DataTypes.STRING(40), allowNull: false },
      reference_id: { type: DataTypes.STRING(120), allowNull: false },
      description: { type: DataTypes.STRING(500), allowNull: false },
      currency_code: { type: DataTypes.STRING(3), allowNull: false },
      status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'POSTED' },
      created_at: { type: DataTypes.DATE, allowNull: false },
      updated_at: { type: DataTypes.DATE, allowNull: false }
    });
    await queryInterface.addConstraint('ledger_transactions', { fields: ['reference_type', 'reference_id'], type: 'unique', name: 'ledger_transactions_reference_unique' });

    await queryInterface.createTable('ledger_entries', {
      id: { type: DataTypes.BIGINT, primaryKey: true, autoIncrement: true, allowNull: false },
      transaction_id: { type: DataTypes.BIGINT, allowNull: false, references: { model: 'ledger_transactions', key: 'id' }, onUpdate: 'CASCADE', onDelete: 'RESTRICT' },
      account_id: { type: DataTypes.BIGINT, allowNull: false, references: { model: 'ledger_accounts', key: 'id' }, onUpdate: 'CASCADE', onDelete: 'RESTRICT' },
      entry_type: { type: DataTypes.STRING(10), allowNull: false },
      amount_minor: { type: DataTypes.BIGINT, allowNull: false },
      created_at: { type: DataTypes.DATE, allowNull: false }
    });
    await queryInterface.addConstraint('ledger_entries', { fields: ['amount_minor'], type: 'check', where: { amount_minor: { [Sequelize.Op.gt]: 0 } }, name: 'ledger_entries_amount_positive' });
    await queryInterface.addConstraint('ledger_entries', { fields: ['entry_type'], type: 'check', where: { entry_type: ['DEBIT', 'CREDIT'] }, name: 'ledger_entries_type_valid' });
    await queryInterface.addIndex('ledger_entries', ['account_id', 'created_at']);
    await queryInterface.addIndex('payments', ['order_id', 'status']);
    await queryInterface.addIndex('refunds', ['order_id', 'status']);
  },

  async down(queryInterface) {
    for (const table of ['ledger_entries', 'ledger_transactions', 'ledger_accounts', 'refunds', 'payments', 'order_items', 'orders', 'cart_items', 'carts']) {
      await queryInterface.dropTable(table);
    }
  }
};
