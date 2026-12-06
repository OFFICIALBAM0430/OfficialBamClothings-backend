'use strict';

module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('financial_audit_export_outbox', {
      audit_log_id: { type: Sequelize.BIGINT, primaryKey: true, allowNull: false },
      event_payload: { type: Sequelize.JSONB, allowNull: false },
      payload_sha256: { type: Sequelize.STRING(64), allowNull: true },
      status: { type: Sequelize.STRING(20), allowNull: false, defaultValue: 'PENDING' },
      attempts: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
      next_attempt_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('NOW') },
      locked_until: { type: Sequelize.DATE, allowNull: true },
      lock_token: { type: Sequelize.UUID, allowNull: true },
      last_error_code: { type: Sequelize.STRING(80), allowNull: true },
      delivered_at: { type: Sequelize.DATE, allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('NOW') },
      updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('NOW') }
    });
    await queryInterface.addIndex('financial_audit_export_outbox', ['status', 'next_attempt_at'], {
      name: 'financial_audit_export_outbox_status_retry_idx'
    });
    await queryInterface.sequelize.query(`
      CREATE OR REPLACE FUNCTION enqueue_financial_audit_export_event()
      RETURNS trigger AS $$
      BEGIN
        INSERT INTO financial_audit_export_outbox (audit_log_id, event_payload, status, attempts, next_attempt_at, created_at, updated_at)
        VALUES (
          NEW.id,
          to_jsonb(NEW),
          'PENDING',
          0,
          NOW(),
          NOW(),
          NOW()
        )
        ON CONFLICT (audit_log_id) DO NOTHING;
        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql;
    `);
    await queryInterface.sequelize.query(`
      CREATE TRIGGER financial_audit_export_after_insert
      AFTER INSERT ON financial_audit_logs
      FOR EACH ROW EXECUTE FUNCTION enqueue_financial_audit_export_event();
    `);
    await queryInterface.sequelize.query(`
      INSERT INTO financial_audit_export_outbox (audit_log_id, event_payload, status, attempts, next_attempt_at, created_at, updated_at)
      SELECT id, to_jsonb(financial_audit_logs), 'PENDING', 0, NOW(), NOW(), NOW()
      FROM financial_audit_logs
      ON CONFLICT (audit_log_id) DO NOTHING;
    `);
  },

  async down(queryInterface) {
    await queryInterface.sequelize.query('DROP TRIGGER IF EXISTS financial_audit_export_after_insert ON financial_audit_logs;');
    await queryInterface.sequelize.query('DROP FUNCTION IF EXISTS enqueue_financial_audit_export_event();');
    await queryInterface.dropTable('financial_audit_export_outbox');
  }
};
