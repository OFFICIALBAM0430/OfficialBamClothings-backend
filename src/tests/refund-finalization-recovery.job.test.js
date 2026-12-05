'use strict';

jest.mock('../services/refund.service', () => ({
  retryPendingRefundFinalizations: jest.fn()
}));

const { retryPendingRefundFinalizations } = require('../services/refund.service');
const {
  runRefundFinalizationRecovery,
  startRefundFinalizationRecoveryJob
} = require('../jobs/refund-finalization-recovery.job');

describe('refund finalization recovery job', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    retryPendingRefundFinalizations.mockResolvedValue({
      examined: 2,
      finalized: 1,
      failed: 1
    });
  });

  test('runs a bounded batch of local refund finalizations', async () => {
    const result = await runRefundFinalizationRecovery();

    expect(retryPendingRefundFinalizations).toHaveBeenCalledWith({ limit: 25 });
    expect(result).toEqual({ examined: 2, finalized: 1, failed: 1 });
  });

  test('does not start a second overlapping recovery batch', async () => {
    let resolveBatch;
    retryPendingRefundFinalizations.mockImplementationOnce(() => new Promise((resolve) => {
      resolveBatch = resolve;
    }));

    const first = runRefundFinalizationRecovery();
    await Promise.resolve();
    const second = await runRefundFinalizationRecovery();

    expect(second).toEqual({ skipped: true });
    expect(retryPendingRefundFinalizations).toHaveBeenCalledTimes(1);

    resolveBatch({ examined: 1, finalized: 1, failed: 0 });
    await expect(first).resolves.toEqual({ examined: 1, finalized: 1, failed: 0 });
  });

  test('starts one five-minute interval and returns the existing timer on repeat calls', () => {
    jest.useFakeTimers();
    const first = startRefundFinalizationRecoveryJob();
    const second = startRefundFinalizationRecoveryJob();

    expect(first).toBe(second);
    expect(jest.getTimerCount()).toBe(1);
    jest.clearAllTimers();
    jest.useRealTimers();
  });
});
