require('dotenv').config();
const app = require('./app');
const { connectDatabase } = require('./config/database');
const { startOrderExpiryJob } = require('./jobs/expire-orders.job');
const { startMerchantReleaseJob } = require('./jobs/merchant-release.job');
const { startRefundFinalizationRecoveryJob } = require('./jobs/refund-finalization-recovery.job');
const { startFinancialAuditOutboxJob } = require('./jobs/financial-audit-outbox.job');
const { startNotificationOutboxJob } = require('./jobs/notification-outbox.job');
const { startEmailNotificationOutboxJob } = require('./jobs/email-notification-outbox.job');
const { startWebhookInboxJob } = require('./jobs/webhook-inbox.job');
const { startOperationalMonitoringJob, runOperationalMonitoringJob } = require('./jobs/operational-monitoring.job');
const { startFinancialAuditExportJob } = require('./jobs/financial-audit-export.job');
const PORT = process.env.PORT || 5000;
const startServer = async () => {
  try {
    // Run one alert-capable connectivity check before startup fails on a database outage.
    await runOperationalMonitoringJob();
    await connectDatabase();
    const server = app.listen(PORT, '0.0.0.0', () => {
      console.log(
        `OfficialBamClothings API running on port ${PORT}`
      );
    });
    startOrderExpiryJob();
    startMerchantReleaseJob();
    startRefundFinalizationRecoveryJob();
    startFinancialAuditOutboxJob();
    startNotificationOutboxJob();
    startEmailNotificationOutboxJob();
    startWebhookInboxJob();
    startOperationalMonitoringJob();
    startFinancialAuditExportJob();
    process.on('unhandledRejection', (error) => {
      console.error('Unhandled Rejection:', error && error.name ? error.name : 'UnhandledError');
      server.close(() => {
        process.exit(1);
      });
    });
  } catch (error) {
    console.error('Unable to start application:', error.name || 'StartupError');
    process.exit(1);
  }
};
startServer();