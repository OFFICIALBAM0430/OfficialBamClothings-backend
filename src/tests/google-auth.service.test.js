'use strict';

const crypto = require('crypto');

jest.mock('../models', () => ({
  User: {},
  Role: {}
}));
jest.mock('../services/auth.service', () => ({
  createSession: jest.fn()
}));

const { verifyGoogleIdToken } = require('../services/google-auth.service');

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

  test('rejects an expired token', async () => {
    await expect(verifyGoogleIdToken(makeToken({ exp: Math.floor(Date.now() / 1000) - 1 })))
      .rejects.toMatchObject({ statusCode: 401 });
  });
});