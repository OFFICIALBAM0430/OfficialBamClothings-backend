'use strict';

const crypto = require('crypto');

jest.mock('../models', () => ({
  User: { findOne: jest.fn(), create: jest.fn() },
  Role: { findOne: jest.fn(), findByPk: jest.fn() }
}));
jest.mock('../services/auth.service', () => ({
  createSession: jest.fn()
}));

const { User, Role } = require('../models');
const { createSession } = require('../services/auth.service');
const { verifyGoogleIdToken, signInWithGoogle } = require('../services/google-auth.service');

const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', {
  modulusLength: 2048
});
const jwk = publicKey.export({ format: 'jwk' });
jwk.kid = 'google-test-key';
jwk.alg = 'RS256';
jwk.use = 'sig';

const makeToken = (overrides = {}) => {
  const header = Buffer.from(JSON.stringify({ alg: 'RS256', kid: jwk.kid, typ: 'JWT' })).toString('base64url');
  const claims = {
    iss: 'https://accounts.google.com',
    aud: 'officialbam-test-client',
    sub: 'google-subject-123',
    email: 'customer@example.com',
    email_verified: true,
    given_name: 'Test',
    family_name: 'Customer',
    iat: Math.floor(Date.now() / 1000),
    exp: Math.floor(Date.now() / 1000) + 3600,
    ...overrides
  };
  const payload = Buffer.from(JSON.stringify(claims)).toString('base64url');
  const signed = `${header}.${payload}`;
  const signature = crypto.sign('RSA-SHA256', Buffer.from(signed), privateKey).toString('base64url');
  return `${signed}.${signature}`;
};

describe('Google ID token verification', () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    jest.clearAllMocks();
    createSession.mockResolvedValue({ access_token: 'access', refresh_token: 'refresh' });
  });

  beforeAll(() => {
    process.env.GOOGLE_CLIENT_ID = 'officialbam-test-client';
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      headers: { get: () => 'public, max-age=3600' },
      json: async () => ({ keys: [jwk] })
    });
  });

  afterAll(() => {
    global.fetch = originalFetch;
    delete process.env.GOOGLE_CLIENT_ID;
  });

  test('verifies the signature and returns trusted identity claims', async () => {
    const identity = await verifyGoogleIdToken(makeToken());
    expect(identity).toEqual({
      googleId: 'google-subject-123',
      email: 'customer@example.com',
      firstName: 'Test',
      lastName: 'Customer'
    });
  });

  test('rejects a token issued for a different OAuth client', async () => {
    await expect(verifyGoogleIdToken(makeToken({ aud: 'another-client' })))
      .rejects.toMatchObject({ statusCode: 401 });
  });

  test('rejects an unverified Google email', async () => {
    await expect(verifyGoogleIdToken(makeToken({ email_verified: false })))
      .rejects.toMatchObject({ statusCode: 401 });
  });

  test('rejects a tampered token signature', async () => {
    const token = makeToken();
    const parts = token.split('.');
    parts[2] = Buffer.alloc(256, 7).toString('base64url');
    await expect(verifyGoogleIdToken(parts.join('.')))
      .rejects.toMatchObject({ statusCode: 401 });
  });

  test('creates a verified CUSTOMER account for a new Google identity', async () => {
    User.findOne.mockResolvedValueOnce(null).mockResolvedValueOnce(null);
    Role.findOne.mockResolvedValue({ id: '5', name: 'CUSTOMER' });
    const createdUser = {
      id: '22',
      first_name: 'Test',
      last_name: 'Customer',
      email: 'customer@example.com',
      role_id: '5',
      status: 'ACTIVE',
      email_verified_at: new Date(),
      update: jest.fn().mockResolvedValue(undefined)
    };
    User.create.mockResolvedValue(createdUser);

    const result = await signInWithGoogle(makeToken());

    expect(User.create).toHaveBeenCalledWith(expect.objectContaining({
      role_id: '5',
      email: 'customer@example.com',
      google_id: 'google-subject-123',
      password_hash: null,
      status: 'ACTIVE'
    }));
    expect(createSession).toHaveBeenCalledWith(expect.objectContaining({ id: '22' }));
    expect(result.user.role).toBe('CUSTOMER');
    expect(result.access_token).toBe('access');
  });

  test('links a Google identity to an existing CUSTOMER account', async () => {
    const existingUser = {
      id: '31',
      role_id: '9',
      first_name: 'Existing',
      last_name: 'Admin',
      email: 'customer@example.com',
      google_id: null,
      email_verified_at: new Date(),
      status: 'ACTIVE',
      role: { name: 'CUSTOMER' },
      save: jest.fn().mockResolvedValue(undefined),
      update: jest.fn().mockResolvedValue(undefined)
    };
    User.findOne.mockResolvedValueOnce(null).mockResolvedValueOnce(existingUser);

    const result = await signInWithGoogle(makeToken());

    expect(User.create).not.toHaveBeenCalled();
    expect(existingUser.google_id).toBe('google-subject-123');
    expect(createSession).toHaveBeenCalled();
    expect(result.user.role).toBe('CUSTOMER');
  });

  test('does not allow public Google sign-in to link a privileged staff account', async () => {
    const adminUser = {
      id: '40',
      role_id: '1',
      first_name: 'Store',
      last_name: 'Admin',
      email: 'customer@example.com',
      google_id: null,
      email_verified_at: new Date(),
      status: 'ACTIVE',
      role: { name: 'ADMIN' },
      save: jest.fn().mockResolvedValue(undefined),
      update: jest.fn().mockResolvedValue(undefined)
    };
    User.findOne.mockResolvedValueOnce(null).mockResolvedValueOnce(adminUser);

    await expect(signInWithGoogle(makeToken())).rejects.toMatchObject({ statusCode: 403 });
    expect(createSession).not.toHaveBeenCalled();
    expect(adminUser.save).not.toHaveBeenCalled();
    expect(adminUser.google_id).toBeNull();
  });

  test('rejects an expired token', async () => {
    await expect(verifyGoogleIdToken(makeToken({ exp: Math.floor(Date.now() / 1000) - 1 })))
      .rejects.toMatchObject({ statusCode: 401 });
  });
});