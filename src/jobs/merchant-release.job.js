'use strict';

const { releaseEligibleEscrows } = require('../services/merchant-release.service');

let timer;

const startMerchantReleaseJob = () => {
  if (timer) return timer;
  const run = async () => {
    try {
      await releaseEligibleEscrows();
    } catch (error) {
      console.error('Merchant release job failed:', error.name || 'MerchantReleaseError');
    }
  };
  timer = setInterval(run, 5 * 60 * 1000);
  if (typeof timer.unref === 'function') timer.unref();
  run();
  return timer;
};

module.exports = { startMerchantReleaseJob };
