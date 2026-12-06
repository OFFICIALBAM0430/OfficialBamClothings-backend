'use strict';

const { authorize } = require('../middleware/auth.middleware');

describe('least-privilege finance authorization', () => {
  const response = () => {
    const res = { status: jest.fn(), json: jest.fn() };
    res.status.mockReturnValue(res);
    return res;
  };

  test('allows FINANCE_ADMIN on financial routes when explicitly permitted', () => {
    const req = { user: { id: 2, role: 'FINANCE_ADMIN' } };
    const res = response();
    const next = jest.fn();
    authorize('FINANCE_ADMIN', 'SUPER_ADMIN')(req, res, next);
    expect(next).toHaveBeenCalledTimes(1);
    expect(res.status).not.toHaveBeenCalled();
  });

  test('does not allow a general ADMIN on finance-only routes', () => {
    const req = { user: { id: 3, role: 'ADMIN' } };
    const res = response();
    const next = jest.fn();
    authorize('FINANCE_ADMIN', 'SUPER_ADMIN')(req, res, next);
    expect(res.status).toHaveBeenCalledWith(403);
    expect(next).not.toHaveBeenCalled();
  });

  test('does not allow FINANCE_ADMIN into general admin-only routes', () => {
    const req = { user: { id: 2, role: 'FINANCE_ADMIN' } };
    const res = response();
    const next = jest.fn();
    authorize('ADMIN', 'SUPER_ADMIN')(req, res, next);
    expect(res.status).toHaveBeenCalledWith(403);
    expect(next).not.toHaveBeenCalled();
  });
});
