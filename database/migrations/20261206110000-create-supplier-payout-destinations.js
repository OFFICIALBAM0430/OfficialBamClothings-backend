'use strict';

module.exports = {
  async up(queryInterface, Sequelize) {
    const { DataTypes } = Sequelize;
    await queryInterface.createTable('supplier_payout_destinations', {
      id: { type: DataTypes.BIGINT, primaryKey: true, autoIncrement: true, allowNull: false },
      supplier_id: { type: DataTypes.BIGINT, allowNull: false, references: { model: 'suppliers', key: 'id' }, onUpdate: 'CASCADE', onDelete: 'RESTRICT' },
      provider: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'PAYSTACK' },
      recipient_code: { type: DataTypes.STRING(100), allowNull: false, unique: true },
      recipient_name: { type: DataTypes.STRING(180), allowNull: false },
      account_name: { type: DataTypes.STRING(180), allowNull: false },
      account_number_last4: { type: DataTypes.STRING(4), allowNull: false },
      bank_code: { type: DataTypes.STRING(20), allowNull: false },
      bank_name: { type: DataTypes.STRING(150), allowNull: false },
      currency_code: { type: DataTypes.STRING(3), allowNull: false },
      status: { type: DataTypes.STRING(30), allowNull: false, defaultValue: 'PENDING_VERIFICATION' },
      created_by: { type: DataTypes.BIGINT, allowNull: false, references: { model: 'users', key: 'id' }, onUpdate: 'CASCADE', onDelete: 'RESTRICT' },
      verified_by: { type: DataTypes.BIGINT, allowNull: true, references: { model: 'users', key: 'id' }, onUpdate: 'CASCADE', onDelete: 'SET NULL' },
      revoked_by: { type: DataTypes.BIGINT, allowNull: true, references: { model: 'users', key: 'id' }, onUpdate: 'CASCADE', onDelete: 'SET NULL' },
      verified_at: { type: DataTypes.DATE, allowNull: true },
      revoked_at: { type: DataTypes.DATE, allowNull: true },
      revocation_reason: { type: DataTypes.STRING(500), allowNull: true },
      created_at: { type: DataTypes.DATE, allowNull: false },
      updated_at: { type: DataTypes.DATE, allowNull: false }
    });
    await queryInterface.addIndex('supplier_payout_destinations', ['supplier_id', 'status'], {
      name: 'supplier_payout_dest_supplier_status_idx'
    });
    await queryInterface.addIndex('supplier_payout_destinations', ['status', 'created_at'], {
      name: 'supplier_payout_dest_status_created_idx'
    });
  },

  async down(queryInterface) {
    await queryInterface.dropTable('supplier_payout_destinations');
  }
};
