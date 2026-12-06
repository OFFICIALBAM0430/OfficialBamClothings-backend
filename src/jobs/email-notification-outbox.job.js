'use strict';

const { sendOperationalAlert } = require('../services/operational-alert.service');

const { deliverEmailNotificationOutbox } = require('../services/email-notification-outbox.service');

let interval = null;
let running = false;

const runEmailNotificationOutbox = async () => {
  if (running) return;
  running = true;
  try { await deliverEmailNotificationOutbox({ limit: 25 }); }
  catch (error) { console.error('Email notification outbox worker failed:', error.name);
    void sendOperationalAlert({ event: 'EMAIL_NOTIFICATION_OUTBOX_FAILED', summary: 'Customer email outbox processing failed.', errorCode: error.name }).catch((alertError) => console.error('Operational alert delivery failed:', alertError.name)); }
  finally { running = false; }
};

const startEmailNotificationOutboxJob = () => {
  if (process.env.EMAIL_NOTIFICATION_OUTBOX_ENABLED !== 'true') {
    console.log('Email notification outbox worker is disabled. Enable it only after applying its migration.');
    return null;
  }
  if (interval) return interval;
  void runEmailNotificationOutbox();
  interval = setInterval(runEmailNotificationOutbox, 15000);
  if (typeof interval.unref === 'function') interval.unref();
  return interval;
};

module.exports = { startEmailNotificationOutboxJob, runEmailNotificationOutbox };
