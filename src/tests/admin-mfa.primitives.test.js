'use strict';

const crypto = require('crypto');
const {
  _testUtils: { base32, decodeBase32, hotp, matchingStep, encryptSecret, decryptSecret }
} = require('../services/admin-mfa.service');

describe('authenticator MFA cryptographic primitives', () => {
  test('encodes and decodes RFC 4648 base32 without losing bytes', () => {
    const source = Buffer.from('OfficialBamClothings MFA');
    expect(decodeBase32(base32(source))).toEqual(source);
  });

  test('matches the RFC 4226 HOTP reference vector', () => {
    const key = Buffer.from('12345678901234567890');
    expect(hotp(key, 0)).toBe('755224');
    expect(hotp(key, 1)).toBe('287082');
    expect(hotp(key, 2)).toBe('359152');
  });

  test('accepts a current TOTP step and rejects a previously consumed step', () => {
    const secret = Buffer.from('test authenticator secret');
    const now = 1_700_000_000_000;
    const step = Math.floor(now / 1000 / 30);
    const code = hotp(secret, step);
    expect(matchingStep(secret, code, now)).toBe(step);
    expect(matchingStep(secret, code, now, step)).toBeNull();
    expect(matchingStep(secret, 'invalid', now)).toBeNull();
  });

  test('encrypts authenticator secrets with AES-256-GCM and detects tampering', () => {
    const key = crypto.randomBytes(32).toString('hex');
    process.env.ADMIN_MFA_ENCRYPTION_KEY = key;
    const secret = 'JBSWY3DPEHPK3PXP';
    const encrypted = encryptSecret(secret);
    expect(decryptSecret(encrypted)).toBe(secret);
    expect(() => decryptSecret({
      ...encrypted,
      secret_ciphertext: Buffer.from('tampered').toString('base64')
    })).toThrow();
  });

  test('refuses missing or malformed encryption keys', () => {
    const previous = process.env.ADMIN_MFA_ENCRYPTION_KEY;
    delete process.env.ADMIN_MFA_ENCRYPTION_KEY;
    expect(() => encryptSecret('secret')).toThrow(/32-byte hexadecimal key/);
    process.env.ADMIN_MFA_ENCRYPTION_KEY = 'not-a-key';
    expect(() => encryptSecret('secret')).toThrow(/32-byte hexadecimal key/);
    if (previous === undefined) delete process.env.ADMIN_MFA_ENCRYPTION_KEY;
    else process.env.ADMIN_MFA_ENCRYPTION_KEY = previous;
  });
});
