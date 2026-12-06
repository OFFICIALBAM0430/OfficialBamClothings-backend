'use strict';

const { retryPendingRefundFinalizations } = require('../services/refund.service');

let timer;
let isRunning = false;

const runRefundFinalizationRecovery = async () => {
  if (isRunning) return { skipped: true };
  isRunning = true;
  try {
    const summary = await retryPendingRefundFinalizations({ limit: 25 });
    if (summary.finalized || summary.failed) {
      console.log('Refund finalization recovery:', summary);
    }
    return summary;
  } catch (error) {
    console.error('Refund finalization recovery job failed:', error.name || 'RefundRecoveryError');
    return { examined: 0, finalized: 0, failed: 0, error: true };
  } finally {
    isRunning = false;
  }
};

const startRefundFinalizationRecoveryJob = () => {
  if (timer) return timer;
  runRefundFinalizationRecovery();
  timer = setInterval(runRefundFinalizationRecovery, 5 * 60 * 1000);
  if (typeof timer.unref === 'function') timer.unref();
  return timer;
};

module.exports = { runRefundFinalizationRecovery, startRefundFinalizationRecoveryJob };
