'use strict';

const { runOperationalMonitoring } = require('../services/operational-monitoring.service');

let interval = null;
let running = false;

const runOperationalMonitoringJob = async () => {
  if (running || process.env.OPERATIONAL_ALERTS_ENABLED !== 'true') return;
  running = true;
  try {
    await runOperationalMonitoring();
  } catch (error) {
    console.error('Operational monitoring job failed:', error.name);
  } finally {
    running = false;
  }
};

const startOperationalMonitoringJob = () => {
  if (process.env.OPERATIONAL_ALERTS_ENABLED !== 'true') {
    console.log('Operational monitoring is disabled.');
    return null;
  }
  if (interval) return interval;
  void runOperationalMonitoringJob();
  interval = setInterval(runOperationalMonitoringJob, 60000);
  if (typeof interval.unref === 'function') interval.unref();
  return interval;
};

module.exports = { startOperationalMonitoringJob, runOperationalMonitoringJob };
