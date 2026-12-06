'use strict';

const { sendOperationalAlert } = require('../services/operational-alert.service');

const { deliverFinancialAuditOutbox } = require('../services/financial-audit-outbox.service');

let interval = null;
let running = false;

const runFinancialAuditOutbox = async () => {
  if (running) return;
  running = true;
  try {
    await deliverFinancialAuditOutbox({ limit: 50 });
  } catch (error) {
    console.error('Financial audit outbox worker failed:', error.name);
    void sendOperationalAlert({ event: 'FINANCIAL_AUDIT_OUTBOX_FAILED', summary: 'Financial audit outbox processing failed.', errorCode: error.name }).catch((alertError) => console.error('Operational alert delivery failed:', alertError.name));
  } finally {
    running = false;
  }
};

const startFinancialAuditOutboxJob = () => {
  if (process.env.FINANCIAL_AUDIT_OUTBOX_ENABLED !== 'true') {
    console.log('Financial audit outbox worker is disabled. Enable it after applying the outbox migration.');
    return null;
  }
  if (interval) return interval;
  void runFinancialAuditOutbox();
  interval = setInterval(runFinancialAuditOutbox, 15000);
  if (typeof interval.unref === 'function') interval.unref();
  return interval;
};

module.exports = { startFinancialAuditOutboxJob, runFinancialAuditOutbox };