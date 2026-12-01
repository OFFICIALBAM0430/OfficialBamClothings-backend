require('dotenv').config();
const app = require('./app');
const { connectDatabase } = require('./config/database');
const PORT = process.env.PORT || 5000;
const startServer = async () => {
  try {
    await connectDatabase();
    const server = app.listen(PORT, () => {
      console.log(
        `OfficialBamClothings API running on port ${PORT}`
      );
    });
    process.on('unhandledRejection', (error) => {
      console.error('Unhandled Rejection:', error);
      server.close(() => {
        process.exit(1);
      });
    });
  } catch (error) {
    console.error('Unable to start application:', error.message);
    process.exit(1);
  }
};
startServer();