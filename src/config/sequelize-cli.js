require('dotenv').config();
const common = {
  dialect: 'postgres',
  logging: false
};
module.exports = {
  development: {
    ...common,
    use_env_variable: 'DATABASE_URL'
  },
  test: {
    ...common,
    use_env_variable: 'TEST_DATABASE_URL'
  },
  production: {
    ...common,
    // Use Neon's direct (non-pooled) endpoint for schema migrations.
    // Keep the pooled DATABASE_URL for normal application traffic.
    use_env_variable: 'MIGRATION_DATABASE_URL',
    dialectOptions: {
      ssl: {
        require: true,
        rejectUnauthorized: true
      }
    }
  }
};
