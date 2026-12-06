const { Sequelize } = require('sequelize');
const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  throw new Error('DATABASE_URL is missing from environment variables');
}
const sequelize = new Sequelize(databaseUrl, {
  dialect: 'postgres',
  logging: process.env.NODE_ENV === 'development'
    ? console.log
    : false,
  pool: {
    max: 10,
    min: 0,
    acquire: 30000,
    idle: 10000
  },
  dialectOptions: process.env.NODE_ENV === 'production'
    ? {
        ssl: {
          require: true,
          rejectUnauthorized: true
        }
      }
    : {}
});
const connectDatabase = async () => {
  try {
    await sequelize.authenticate();
    console.log('PostgreSQL database connected successfully');
  } catch (error) {
    console.error('Database connection failed:', error.name || 'DatabaseError');
    throw error;
  }
};
module.exports = {
  sequelize,
  connectDatabase
};