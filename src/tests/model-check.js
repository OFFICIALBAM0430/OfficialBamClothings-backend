require('dotenv').config();
const models = require('../models');
const { sequelize } = require('../config/database');
const checkModels = async () => {
  try {
    await sequelize.authenticate();
    console.log('Database connection successful');
    console.log('\nRegistered Sequelize models:');
    Object.keys(models).forEach((modelName) => {
      console.log(`- ${modelName}`);
    });
    console.log('\nAll models loaded successfully');
  } catch (error) {
    console.error('Model check failed:', error.message);
    process.exitCode = 1;
  } finally {
    await sequelize.close();
  }
};
checkModels();