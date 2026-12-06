'use strict';

const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { AdminMfaCredential, AuthSession, User, Role } = require('../models');

const PERIOD_SECONDS = 30;
const ENROLLMENT_MINUTES = 10;
const MFA_WINDOW_MS = 10 * 60 * 1000;
const base32 = (buffer) => {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = 0;
  let value = 0;
  let output = '';
  for (const byte of buffer) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += alphabet[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) output += alphabet[(value << (5 - bits)) & 31];
  return output;
};
const decodeBase32 = (input) => {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = 0;
  let value = 0;
  const output = [];
  for (const char of input.replace(/=+$/,'').toUpperCase()) {
    const index = alphabet.indexOf(char);
    if (index < 0) throw new Error('Invalid stored MFA secret.');
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      output.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(output);
};
const encryptionKey = () => {
  const value = process.env.ADMIN_MFA_ENCRYPTION_KEY || '';
  if (!/^[a-f0-9]{64}$/i.test(value)) {
    throw new Error('ADMIN_MFA_ENCRYPTION_KEY must be a 32-byte hexadecimal key.');
  }
  return Buffer.from(value, 'hex');
};
const encryptSecret = (secret) => {
  const nonce = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', encryptionKey(), nonce);
  const ciphertext = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
  return {
    secret_ciphertext: ciphertext.toString('base64'),
    secret_nonce: nonce.toString('hex'),
    secret_auth_tag: cipher.getAuthTag().toString('hex')
  };
};
const decryptSecret = (record) => {
  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    encryptionKey(),
    Buffer.from(record.secret_nonce, 'hex')
  );
  decipher.setAuthTag(Buffer.from(record.secret_auth_tag, 'hex'));
  return Buffer.concat([
    decipher.update(Buffer.from(record.secret_ciphertext, 'base64')),
    decipher.final()
  ]).toString('utf8');
};
const hotp = (secret, counter) => {
  const counterBuffer = Buffer.alloc(8);
  counterBuffer.writeBigUInt64BE(BigInt(counter));
  const digest = crypto.createHmac('sha1', secret).update(counterBuffer).digest();
  const offset = digest[digest.length - 1] & 0x0f;
  const binary = ((digest[offset] & 0x7f) << 24)
    | ((digest[offset + 1] & 0xff) << 16)
    | ((digest[offset + 2] & 0xff) << 8)
    | (digest[offset + 3] & 0xff);
  return String(binary % 1000000).padStart(6, '0');
};
const matchingStep = (secret, code, now = Date.now(), lastUsedStep = null) => {
  if (!/^\d{6}$/.test(String(code || ''))) return null;
  const current = Math.floor(now / 1000 / PERIOD_SECONDS);
  for (const step of [current - 1, current, current + 1]) {
    if (step < 0 || (lastUsedStep !== null && BigInt(step) <= BigInt(lastUsedStep))) continue;
    const expected = hotp(secret, step);
    const a = Buffer.from(expected);
    const b = Buffer.from(String(code));
    if (a.length === b.length && crypto.timingSafeEqual(a, b)) return step;
  }
  return null;
};
const requireFinanceUser = async (userId) => {
  const user = await User.findByPk(userId, {
    include: [{ model: Role, as: 'role', attributes: ['name'] }]
  });
  if (!user || !['FINANCE_ADMIN', 'SUPER_ADMIN'].includes(user.role?.name)) {
    const error = new Error('Finance administrator access is required.');
    error.statusCode = 403;
    throw error;
  }
  return user;
};

const beginEnrollment = async (userId, currentPassword) => {
  const user = await requireFinanceUser(userId);
  if (!user.password_hash || !await bcrypt.compare(currentPassword, user.password_hash)) {
    const error = new Error('Current password verification failed.');
    error.statusCode = 401;
    throw error;
  }
  const existing = await AdminMfaCredential.findOne({ where: { user_id: userId } });
  if (existing?.enabled_at) {
    const error = new Error('Authenticator MFA is already enabled. Contact a super administrator for a supervised reset.');
    error.statusCode = 409;
    throw error;
  }
  const secret = base32(crypto.randomBytes(20));
  const encrypted = encryptSecret(secret);
  const expires = new Date(Date.now() + ENROLLMENT_MINUTES * 60 * 1000);
  await AdminMfaCredential.upsert({
    user_id: userId,
    ...encrypted,
    enabled_at: null,
    pending_expires_at: expires,
    last_used_step: null
  });
  const issuer = 'OfficialBamClothings';
  const label = encodeURIComponent(`${issuer}:${userId}`);
  const uri = `otpauth://totp/${label}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;
  return { secret, otpauth_uri: uri, expires_at: expires };
};

const confirmEnrollment = async (userId, code) => {
  await requireFinanceUser(userId);
  return User.sequelize.transaction(async (transaction) => {
    const record = await AdminMfaCredential.findOne({
      where: { user_id: userId },
      transaction,
      lock: transaction.LOCK.UPDATE
    });
    if (!record || record.enabled_at || !record.pending_expires_at
      || new Date(record.pending_expires_at).getTime() <= Date.now()) {
      const error = new Error('MFA enrollment is missing or expired. Start enrollment again.');
      error.statusCode = 400;
      throw error;
    }
    const secret = decodeBase32(decryptSecret(record));
    const step = matchingStep(secret, code);
    if (step === null) {
      const error = new Error('Invalid authenticator code.');
      error.statusCode = 400;
      throw error;
    }
    record.enabled_at = new Date();
    record.pending_expires_at = null;
    record.last_used_step = step;
    await record.save({ transaction });
    return { enabled: true, message: 'Authenticator MFA is now enabled.' };
  });
};

const verifyChallenge = async ({ userId, sessionId, code }) => {
  await requireFinanceUser(userId);
  return User.sequelize.transaction(async (transaction) => {
    const record = await AdminMfaCredential.findOne({
      where: { user_id: userId },
      transaction,
      lock: transaction.LOCK.UPDATE
    });
    if (!record || !record.enabled_at) {
      const error = new Error('Authenticator MFA must be enrolled before finance access.');
      error.statusCode = 403;
      throw error;
    }
    const secret = decodeBase32(decryptSecret(record));
    const step = matchingStep(secret, code, Date.now(), record.last_used_step);
    if (step === null) {
      const error = new Error('Invalid or already-used authenticator code.');
      error.statusCode = 401;
      throw error;
    }
    const session = await AuthSession.findOne({
      where: { id: sessionId, user_id: userId, revoked_at: null },
      transaction,
      lock: transaction.LOCK.UPDATE
    });
    if (!session || new Date(session.expires_at).getTime() <= Date.now()) {
      const error = new Error('Session is no longer active. Sign in again.');
      error.statusCode = 401;
      throw error;
    }
    record.last_used_step = step;
    await record.save({ transaction });
    session.admin_mfa_verified_at = new Date();
    await session.save({ transaction });
    return { verified: true, valid_for_seconds: MFA_WINDOW_MS / 1000 };
  });
};

const getStatus = async (userId) => {
  await requireFinanceUser(userId);
  const record = await AdminMfaCredential.findOne({ where: { user_id: userId } });
  return { enabled: Boolean(record?.enabled_at), enrollment_pending: Boolean(record && !record.enabled_at && record.pending_expires_at && new Date(record.pending_expires_at).getTime() > Date.now()) };
};

module.exports = {
  beginEnrollment,
  confirmEnrollment,
  verifyChallenge,
  getStatus,
  MFA_WINDOW_MS,
  _testUtils: { base32, decodeBase32, hotp, matchingStep, encryptSecret, decryptSecret }
};
