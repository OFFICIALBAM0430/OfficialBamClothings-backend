'use strict';

jest.mock('../models', () => ({
  AuthSession: { findOne: jest.fn() }
}));

const { AuthSession } = require('../models');
const { requireRecentAdminMfa } = require('../middleware/require-admin-mfa.middleware');

describe('finance administrator step-up middleware', () => {
  const makeResponse = () => {
    const res = { status: jest.fn(), json: jest.fn() };
    res.status.mockReturnValue(res);
    return res;
  };

  beforeEach(() => jest.clearAllMocks());

  test('allows a general ADMIN through reconciliation routes without changing existing access', async () => {
    const req = { user: { id: 1, role: 'ADMIN' } };
    const next = jest.fn();
    await requireRecentAdminMfa(req, makeResponse(), next);
    expect(next).toHaveBeenCalledTimes(1);
    expect(AuthSession.findOne).not.toHaveBeenCalled();
  });

  test('blocks a finance administrator without a recent step-up challenge', async () => {
    AuthSession.findOne.mockResolvedValue({ id: 'session-1', admin_mfa_verified_at: null });
    const req = { user: { id: 2, role: 'FINANCE_ADMIN', sessionId: 'session-1' } };
    const res = makeResponse();
    const next = jest.fn();
    await requireRecentAdminMfa(req, res, next);
    expect(res.status).toHaveBeenCalledWith(403);
    expect(res.json.mock.calls[0][0].code).toBe('ADMIN_MFA_REQUIRED');
    expect(next).not.toHaveBeenCalled();
  });

  test('allows a finance administrator with a verification from the last ten minutes', async () => {
    AuthSession.findOne.mockResolvedValue({
      id: 'session-1',
      admin_mfa_verified_at: new Date(Date.now() - 30_000),
      expires_at: new Date(Date.now() + 60 * 60 * 1000)
    });
    const req = { user: { id: 2, role: 'FINANCE_ADMIN', sessionId: 'session-1' } };
    const next = jest.fn();
    await requireRecentAdminMfa(req, makeResponse(), next);
    expect(next).toHaveBeenCalledTimes(1);
  });

  test('rejects an expired session even when the MFA timestamp is recent', async () => {
    AuthSession.findOne.mockResolvedValue({
      id: 'session-1',
      admin_mfa_verified_at: new Date(),
      expires_at: new Date(Date.now() - 1000)
    });
    const req = { user: { id: 2, role: 'FINANCE_ADMIN', sessionId: 'session-1' } };
    const res = makeResponse();
    const next = jest.fn();
    await requireRecentAdminMfa(req, res, next);
    expect(res.status).toHaveBeenCalledWith(403);
    expect(next).not.toHaveBeenCalled();
  });

  test('requires a new code after the ten-minute step-up window expires', async () => {
    AuthSession.findOne.mockResolvedValue({
      id: 'session-1',
      admin_mfa_verified_at: new Date(Date.now() - 11 * 60 * 1000)
    });
    const req = { user: { id: 2, role: 'SUPER_ADMIN', sessionId: 'session-1' } };
    const res = makeResponse();
    const next = jest.fn();
    await requireRecentAdminMfa(req, res, next);
    expect(res.status).toHaveBeenCalledWith(403);
    expect(next).not.toHaveBeenCalled();
  });
});
