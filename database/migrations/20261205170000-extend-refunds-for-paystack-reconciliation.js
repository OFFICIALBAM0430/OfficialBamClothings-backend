'use strict';

module.exports = {
  async up(queryInterface, Sequelize) {
    const { DataTypes } = Sequelize;
    await queryInterface.addColumn('refunds', 'provider_refund_id', { type: DataTypes.STRING(80), allowNull: true });
    await queryInterface.addColumn('refunds', 'provider_status', { type: DataTypes.STRING(40), allowNull: true });
    await queryInterface.addColumn('refunds', 'requested_by', {
      type: DataTypes.BIGINT,
      allowNull: true,
      references: { model: 'users', key: 'id' },
      onUpdate: 'CASCADE',
      onDelete: 'SET NULL'
    });
    await queryInterface.addColumn('refunds', 'completed_at', { type: DataTypes.DATE, allowNull: true });
    await queryInterface.addIndex('refunds', ['provider_refund_id'], {
      unique: true,
      name: 'refunds_provider_refund_id_unique',
      where: { provider_refund_id: { [Sequelize.Op.ne]: null } }
    });
    await queryInterface.addIndex('refunds', ['payment_id', 'status'], { name: 'refunds_payment_status_idx' });
  },
  async down(queryInterface) {
    await queryInterface.removeIndex('refunds', 'refunds_payment_status_idx');
    await queryInterface.removeIndex('refunds', 'refunds_provider_refund_id_unique');
    await queryInterface.removeColumn('refunds', 'completed_at');
    await queryInterface.removeColumn('refunds', 'requested_by');
    await queryInterface.removeColumn('refunds', 'provider_status');
    await queryInterface.removeColumn('refunds', 'provider_refund_id');
  }
};