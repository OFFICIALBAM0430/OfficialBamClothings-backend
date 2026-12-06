'use strict';

jest.mock('bcryptjs', () => ({ compare: jest.fn().mockResolvedValue(true) }));
jest.mock('../models', () => ({
  AdminMfaCredential: { findOne: jest.fn(), upsert: jest.fn() },
  AuthSession: { findOne: jest.fn() },
  User: {
    findByPk: jest.fn(),
    sequelize: { transaction: jest.fn(async (callback) => callback({ LOCK: { UPDATE: 'UPDATE' } })) }
  },
  Role: {}
}));

const { AdminMfaCredential, AuthSession, User } = require('../models');
const service = require('../services/admin-mfa.service');
const { base32, hotp, encryptSecret } = service._testUtils;

describe('finance administrator MFA lifecycle', () => {
  const previousKey = process.env.ADMIN_MFA_ENCRYPTION_KEY;
  const originalNow = Date.now;
  const secret = Buffer.from('OfficialBamFinanceMFASecret');

  beforeEach(() => {
    jest.clearAllMocks();
    process.env.ADMIN_MFA_ENCRYPTION_KEY = 'c'.repeat(64);
    User.findByPk.mockResolvedValue({
      id: '12',
      password_hash: 'bcrypt-hash',
      role: { name: 'FINANCE_ADMIN' }
    });
  });

  afterAll(() => {
    Date.now = originalNow;
    if (previousKey === undefined) delete process.env.ADMIN_MFA_ENCRYPTION_KEY;
    else process.env.ADMIN_MFA_ENCRYPTION_KEY = previousKey;
  });

  test('requires finance role and password reauthentication before enrollment', async () => {
    const result = await service.beginEnrollment('12', 'current-password');
    expect(result.secret).toMatch(/^[A-Z2-7]+$/);
    expect(result.otpauth_uri).toContain('otpauth://totp/');
    expect(result.otpauth_uri).toContain('OfficialBamClothings');
    expect(AdminMfaCredential.upsert).toHaveBeenCalledWith(expect.objectContaining({
      user_id: '12',
      enabled_at: null,
      pending_expires_at: expect.any(Date)
    }));
  });

  test('rejects enrollment for a non-finance role', async () => {
    User.findByPk.mockResolvedValue({ id: '12', role: { name: 'CUSTOMER' } });
    await expect(service.beginEnrollment('12', 'password')).rejects.toMatchObject({ statusCode: 403 });
    expect(AdminMfaCredential.upsert).not.toHaveBeenCalled();
  });

  test('confirms enrollment with a valid TOTP and stores its consumed step', async () => {
    const now = 1_800_000_000_000;
    Date.now = () => now;
    const encodedSecret = base32(secret);
    const record = {
      ...encryptSecret(encodedSecret),
      enabled_at: null,
      pending_expires_at: new Date(now + 60_000),
      last_used_step: null,
      save: jest.fn().mockResolvedValue(true)
    };
    AdminMfaCredential.findOne.mockResolvedValue(record);
    const step = Math.floor(now / 1000 / 30);
    const result = await service.confirmEnrollment('12', hotp(secret, step));
    expect(result.enabled).toBe(true);
    expect(record.enabled_at).toEqual(new Date(now));
    expect(record.pending_expires_at).toBeNull();
    expect(record.last_used_step).toBe(step);
    expect(record.save).toHaveBeenCalled();
  });

  test('records step-up on the current active session and prevents code replay', async () => {
    const now = 1_800_000_000_000;
    Date.now = () => now;
    const step = Math.floor(now / 1000 / 30);
    const record = {
      ...encryptSecret(base32(secret)),
      enabled_at: new Date(now - 1000),
      pending_expires_at: null,
      last_used_step: null,
      save: jest.fn().mockResolvedValue(true)
    };
    const session = {
      expires_at: new Date(now + 60 * 60 * 1000),
      admin_mfa_verified_at: null,
      save: jest.fn().mockResolvedValue(true)
    };
    AdminMfaCredential.findOne.mockResolvedValue(record);
    AuthSession.findOne.mockResolvedValue(session);
    const result = await service.verifyChallenge({ userId: '12', sessionId: 'session-1', code: hotp(secret, step) });
    expect(result).toEqual({ verified: true, valid_for_seconds: 600 });
    expect(session.admin_mfa_verified_at).toEqual(new Date(now));
    expect(session.save).toHaveBeenCalled();
    await expect(service.verifyChallenge({ userId: '12', sessionId: 'session-1', code: hotp(secret, step) }))
      .rejects.toMatchObject({ statusCode: 401 });
  });

  test('rejects an expired session before granting finance step-up', async () => {
    const now = 1_800_000_000_000;
    Date.now = () => now;
    const step = Math.floor(now / 1000 / 30);
    AdminMfaCredential.findOne.mockResolvedValue({
      ...encryptSecret(base32(secret)),
      enabled_at: new Date(now - 1000),
      last_used_step: null,
      save: jest.fn()
    });
    AuthSession.findOne.mockResolvedValue({ expires_at: new Date(now - 1) });
    await expect(service.verifyChallenge({ userId: '12', sessionId: 'expired', code: hotp(secret, step) }))
      .rejects.toMatchObject({ statusCode: 401 });
  });
});
