'use strict';

const crypto = require('crypto');
const { User, Role } = require('../models');
const { createSession } = require('./auth.service');

let cachedGoogleKeys = null;
let googleKeysExpireAt = 0;

const authenticationError = () => {
  const error = new Error('Google sign-in could not be verified. Please try again.');
  error.statusCode = 401;
  return error;
};

const getGoogleSigningKeys = async () => {
  if (cachedGoogleKeys && Date.now() < googleKeysExpireAt) return cachedGoogleKeys;

  let response;
  try {
    response = await fetch('https://www.googleapis.com/oauth2/v3/certs', {
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(10000)
    });
  } catch (error) {
    const unavailable = new Error('Google identity verification is temporarily unavailable.');
    unavailable.statusCode = 503;
    throw unavailable;
  }
  if (!response.ok) {
    const unavailable = new Error('Google identity verification is temporarily unavailable.');
    unavailable.statusCode = 503;
    throw unavailable;
  }

  const payload = await response.json().catch(() => null);
  if (!payload || !Array.isArray(payload.keys)) {
    const unavailable = new Error('Google identity verification is temporarily unavailable.');
    unavailable.statusCode = 503;
    throw unavailable;
  }

  const cacheHeader = response.headers.get('cache-control') || '';
  const maxAgeMatch = cacheHeader.match(/max-age=(\d+)/i);
  const maxAgeSeconds = maxAgeMatch ? Math.min(Number(maxAgeMatch[1]), 86400) : 300;
  cachedGoogleKeys = payload.keys;
  googleKeysExpireAt = Date.now() + Math.max(60, maxAgeSeconds) * 1000;
  return cachedGoogleKeys;
};

const verifyGoogleIdToken = async (idToken) => {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  if (!clientId) throw new Error('GOOGLE_CLIENT_ID is not configured');

  const parts = String(idToken || '').split('.');
  if (parts.length !== 3) throw authenticationError();

  let header;
  let claims;
  try {
    header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
    claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
  } catch (error) {
    throw authenticationError();
  }

  if (header.alg !== 'RS256' || !header.kid) throw authenticationError();
  const keys = await getGoogleSigningKeys();
  let jwk = keys.find((key) => key.kid === header.kid && key.alg === 'RS256' && key.use === 'sig');
  if (!jwk) {
    cachedGoogleKeys = null;
    googleKeysExpireAt = 0;
    const refreshedKeys = await getGoogleSigningKeys();
    jwk = refreshedKeys.find((key) => key.kid === header.kid && key.alg === 'RS256' && key.use === 'sig');
  }
  if (!jwk) throw authenticationError();

  let signatureValid = false;
  try {
    const publicKey = crypto.createPublicKey({ key: jwk, format: 'jwk' });
    signatureValid = crypto.verify(
      'RSA-SHA256',
      Buffer.from(`${parts[0]}.${parts[1]}`),
      publicKey,
      Buffer.from(parts[2], 'base64url')
    );
  } catch (error) {
    throw authenticationError();
  }

  const issuerValid = ['accounts.google.com', 'https://accounts.google.com'].includes(claims.iss);
  const audienceValid = claims.aud === clientId ||
    (Array.isArray(claims.aud) && claims.aud.includes(clientId));
  const authorizedPartyValid = !Array.isArray(claims.aud) || claims.azp === clientId;
  const nowSeconds = Math.floor(Date.now() / 1000);
  const expiryValid = Number.isFinite(Number(claims.exp)) && Number(claims.exp) > nowSeconds;
  const issuedAtValid = Number.isFinite(Number(claims.iat)) && Number(claims.iat) <= nowSeconds + 300;
  const emailVerified = claims.email_verified === true || claims.email_verified === 'true';

  if (!signatureValid || !issuerValid || !audienceValid || !authorizedPartyValid ||
      !expiryValid || !issuedAtValid || !emailVerified || !claims.sub || !claims.email) {
    throw authenticationError();
  }

  return {
    googleId: String(claims.sub),
    email: String(claims.email).trim().toLowerCase(),
    firstName: String(claims.given_name || claims.name || 'Google').trim().slice(0, 100),
    lastName: String(claims.family_name || 'User').trim().slice(0, 100)
  };
};

const signInWithGoogle = async (idToken) => {
  const identity = await verifyGoogleIdToken(idToken);
  let user = await User.findOne({
    where: { google_id: identity.googleId },
    include: [{ model: Role, as: 'role', attributes: ['name'] }]
  });

  if (!user) {
    user = await User.findOne({
      where: { email: identity.email },
      include: [{ model: Role, as: 'role', attributes: ['name'] }]
    });

    if (user) {
      const existingRole = user.role ? user.role.name : (await Role.findByPk(user.role_id))?.name || null;
      if (existingRole !== 'CUSTOMER') {
        const error = new Error('Google sign-in is available for customer accounts only.');
        error.statusCode = 403;
        throw error;
      }
      if (user.status === 'DISABLED' || user.status === 'SUSPENDED') {
        const error = new Error('This account is unavailable. Contact support.');
        error.statusCode = 403;
        throw error;
      }
      if (user.google_id && user.google_id !== identity.googleId) {
        const error = new Error('This email is already linked to another Google account.');
        error.statusCode = 409;
        throw error;
      }
      // Google has verified control of this exact email address. Link it to
      // the existing account without changing its role or password.
      user.google_id = identity.googleId;
      user.email_verified_at = user.email_verified_at || new Date();
      if (user.status === 'PENDING_VERIFICATION') user.status = 'ACTIVE';
      await user.save();
    } else {
      const customerRole = await Role.findOne({ where: { name: 'CUSTOMER' } });
      if (!customerRole) throw new Error('CUSTOMER role is missing. Run the role seeder first.');
      user = await User.create({
        role_id: customerRole.id,
        first_name: identity.firstName || 'Google',
        last_name: identity.lastName || 'User',
        email: identity.email,
        google_id: identity.googleId,
        password_hash: null,
        status: 'ACTIVE',
        email_verified_at: new Date()
      });
      user.role = customerRole;
    }
  }

  if (user.status !== 'ACTIVE' || !user.email_verified_at) {
    const error = new Error('This account is unavailable. Contact support.');
    error.statusCode = 403;
    throw error;
  }

  const role = user.role ? user.role.name : (await Role.findByPk(user.role_id))?.name || null;
  // Google sign-in is customer-only. Privileged staff accounts retain their
  // existing authentication path and cannot be linked through public OAuth.
  if (role !== 'CUSTOMER') {
    const error = new Error('Google sign-in is available for customer accounts only.');
    error.statusCode = 403;
    throw error;
  }

  const tokens = await createSession(user);
  await user.update({ last_login_at: new Date() });

  return {
    ...tokens,
    user: {
      id: user.id,
      first_name: user.first_name,
      last_name: user.last_name,
      email: user.email,
      role
    }
  };
};

module.exports = { verifyGoogleIdToken, signInWithGoogle };