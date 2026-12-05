'use strict';

module.exports = {
  async up(queryInterface, Sequelize) {
    const { DataTypes } = Sequelize;
    await queryInterface.createTable('shipments', {
      id: { type: DataTypes.BIGINT, primaryKey: true, autoIncrement: true, allowNull: false },
      order_id: { type: DataTypes.BIGINT, allowNull: false, references: { model: 'orders', key: 'id' }, onUpdate: 'CASCADE', onDelete: 'RESTRICT' },
      carrier_slug: { type: DataTypes.STRING(100), allowNull: false },
      carrier_name: { type: DataTypes.STRING(150), allowNull: true },
      tracking_number: { type: DataTypes.STRING(180), allowNull: false },
      provider: { type: DataTypes.STRING(30), allowNull: false, defaultValue: 'AFTERSHIP' },
      provider_tracking_id: { type: DataTypes.STRING(128), allowNull: true, unique: true },
      tracking_url: { type: DataTypes.TEXT, allowNull: true },
      status: { type: DataTypes.STRING(30), allowNull: false, defaultValue: 'REGISTERING' },
      estimated_delivery_at: { type: DataTypes.DATE, allowNull: true },
      delivered_at: { type: DataTypes.DATE, allowNull: true },
      last_event_at: { type: DataTypes.DATE, allowNull: true },
      latest_event: { type: DataTypes.JSONB, allowNull: true },
      created_by: { type: DataTypes.BIGINT, allowNull: true, references: { model: 'users', key: 'id' }, onUpdate: 'CASCADE', onDelete: 'SET NULL' },
      created_at: { type: DataTypes.DATE, allowNull: false },
      updated_at: { type: DataTypes.DATE, allowNull: false }
    });
    await queryInterface.addIndex('shipments', ['order_id', 'status'], { name: 'shipments_order_status_idx' });
    await queryInterface.addIndex('shipments', ['provider', 'carrier_slug', 'tracking_number'], { unique: true, name: 'shipments_provider_carrier_tracking_unique' });
    await queryInterface.createTable('shipment_checkpoints', {
      id: { type: DataTypes.BIGINT, primaryKey: true, autoIncrement: true, allowNull: false },
      shipment_id: { type: DataTypes.BIGINT, allowNull: false, references: { model: 'shipments', key: 'id' }, onUpdate: 'CASCADE', onDelete: 'CASCADE' },
      provider_event_hash: { type: DataTypes.STRING(128), allowNull: false },
      status: { type: DataTypes.STRING(30), allowNull: false },
      message: { type: DataTypes.TEXT, allowNull: true },
      location: { type: DataTypes.STRING(300), allowNull: true },
      city: { type: DataTypes.STRING(120), allowNull: true },
      state: { type: DataTypes.STRING(120), allowNull: true },
      country_code: { type: DataTypes.STRING(3), allowNull: true },
      checkpoint_at: { type: DataTypes.DATE, allowNull: false },
      raw_event: { type: DataTypes.JSONB, allowNull: true },
      created_at: { type: DataTypes.DATE, allowNull: false },
      updated_at: { type: DataTypes.DATE, allowNull: false }
    });
    await queryInterface.addConstraint('shipment_checkpoints', {
      fields: ['shipment_id', 'provider_event_hash'],
      type: 'unique',
      name: 'shipment_checkpoints_event_unique'
    });
    await queryInterface.addIndex('shipment_checkpoints', ['shipment_id', 'checkpoint_at'], { name: 'shipment_checkpoints_timeline_idx' });
  },

  async down(queryInterface) {
    await queryInterface.dropTable('shipment_checkpoints');
    await queryInterface.dropTable('shipments');
  }
};
