'use strict';

const { sendOperationalAlert } = require('../services/operational-alert.service');

const { deliverWebhookEvents } = require('../services/webhook-inbox.service');

let interval = null;
let running = false;

const runWebhookInbox = async () => {
  if (running) return;
  running = true;
  try {
    await deliverWebhookEvents({ limit: 50 });
  } catch (error) {
    console.error('Webhook inbox worker failed:', error.name);
    void sendOperationalAlert({ event: 'WEBHOOK_INBOX_WORKER_FAILED', summary: 'Webhook inbox processing failed.', errorCode: error.name }).catch((alertError) => console.error('Operational alert delivery failed:', alertError.name));
  } finally {
    running = false;
  }
};

const startWebhookInboxJob = () => {
  if (process.env.WEBHOOK_INBOX_ENABLED !== 'true') {
    console.log('Webhook inbox worker is disabled. Enable only after applying its migration.');
    return null;
  }
  if (interval) return interval;
  void runWebhookInbox();
  interval = setInterval(runWebhookInbox, 5000);
  if (typeof interval.unref === 'function') interval.unref();
  return interval;
};

module.exports = { startWebhookInboxJob, runWebhookInbox };
