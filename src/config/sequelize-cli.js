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
    use_env_variable: 'DATABASE_URL',
    dialectOptions: {
      ssl: {
        require: true,
        rejectUnauthorized: true
      }
    }
  }
};