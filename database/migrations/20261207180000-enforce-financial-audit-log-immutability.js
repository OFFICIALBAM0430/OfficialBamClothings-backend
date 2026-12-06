'use strict';

module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.query(`
      CREATE OR REPLACE FUNCTION prevent_financial_audit_log_mutation()
      RETURNS trigger
      LANGUAGE plpgsql
      AS $$
      BEGIN
        RAISE EXCEPTION 'financial_audit_logs is append-only'
          USING ERRCODE = '55000';
      END;
      $$;
    `);
    await queryInterface.sequelize.query(`
      CREATE TRIGGER financial_audit_logs_append_only
      BEFORE UPDATE OR DELETE OR TRUNCATE ON financial_audit_logs
      FOR EACH STATEMENT
      EXECUTE FUNCTION prevent_financial_audit_log_mutation();
    `);
  },

  async down(queryInterface) {
    await queryInterface.sequelize.query('DROP TRIGGER IF EXISTS financial_audit_logs_append_only ON financial_audit_logs');
    await queryInterface.sequelize.query('DROP FUNCTION IF EXISTS prevent_financial_audit_log_mutation()');
  }
};
