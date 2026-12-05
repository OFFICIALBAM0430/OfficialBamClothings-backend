'use strict';

const { deliverFinancialAuditOutbox } = require('../services/financial-audit-outbox.service');

let interval = null;
let running = false;

const runFinancialAuditOutbox = async () => {
  if (running) return;
  running = true;
  try {
    await deliverFinancialAuditOutbox({ limit: 50 });
  } catch (error) {
    console.error('Financial audit outbox worker failed:', error.message);
  } finally {
    running = false;
  }
};

const startFinancialAuditOutboxJob = () => {
  if (interval) return interval;
  void runFinancialAuditOutbox();
  interval = setInterval(runFinancialAuditOutbox, 15000);
  if (typeof interval.unref === 'function') interval.unref();
  return interval;
};

module.exports = { startFinancialAuditOutboxJob, runFinancialAuditOutbox };