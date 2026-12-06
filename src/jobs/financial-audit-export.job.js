'use strict';

const { deliverFinancialAuditExport } = require('../services/financial-audit-export.service');
const { sendOperationalAlert } = require('../services/operational-alert.service');

let interval = null;
let running = false;

const runFinancialAuditExport = async () => {
  if (running || process.env.FINANCIAL_AUDIT_EXPORT_ENABLED !== 'true') return;
  running = true;
  try {
    await deliverFinancialAuditExport({ limit: 25 });
  } catch (error) {
    console.error('Financial audit export worker failed:', error.name);
    void sendOperationalAlert({
      event: 'FINANCIAL_AUDIT_EXPORT_WORKER_FAILED',
      summary: 'The external financial audit archive worker could not complete.',
      errorCode: error.name
    }).catch((alertError) => console.error('Financial audit export alert failed:', alertError.name));
  } finally {
    running = false;
  }
};

const startFinancialAuditExportJob = () => {
  if (process.env.FINANCIAL_AUDIT_EXPORT_ENABLED !== 'true') return null;
  if (interval) return interval;
  void runFinancialAuditExport();
  interval = setInterval(runFinancialAuditExport, 30000);
  if (typeof interval.unref === 'function') interval.unref();
  return interval;
};

module.exports = { startFinancialAuditExportJob, runFinancialAuditExport };
