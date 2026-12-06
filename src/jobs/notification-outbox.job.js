'use strict';

const { sendOperationalAlert } = require('../services/operational-alert.service');

const { deliverNotificationOutbox } = require('../services/notification-outbox.service');

let interval = null;
let running = false;

const runNotificationOutbox = async () => {
  if (running) return;
  running = true;
  try {
    await deliverNotificationOutbox({ limit: 50 });
  } catch (error) {
    console.error('Notification outbox worker failed:', error.name);
    void sendOperationalAlert({ event: 'NOTIFICATION_OUTBOX_FAILED', summary: 'In-app notification outbox processing failed.', errorCode: error.name }).catch((alertError) => console.error('Operational alert delivery failed:', alertError.name));
  } finally {
    running = false;
  }
};

const startNotificationOutboxJob = () => {
  if (process.env.NOTIFICATION_OUTBOX_ENABLED !== 'true') {
    console.log('Notification outbox worker is disabled. Enable it after applying the notification outbox migration.');
    return null;
  }
  if (interval) return interval;
  void runNotificationOutbox();
  interval = setInterval(runNotificationOutbox, 10000);
  if (typeof interval.unref === 'function') interval.unref();
  return interval;
};

module.exports = { startNotificationOutboxJob, runNotificationOutbox };