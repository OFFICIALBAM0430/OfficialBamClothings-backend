'use strict';

const { User, Role } = require('../models');
const { createSession } = require('./auth.service');

const authenticationError = () => {
  const error = new Error('Google sign-in could not be verified. Please try again.');
  error.statusCode = 401;
  return error;
};

const verifyGoogleIdToken = async (idToken) => {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  if (!clientId) throw new Error('GOOGLE_CLIENT_ID is not configured');

  let response;
  try {
    const url = new URL('https://oauth2.googleapis.com/tokeninfo');
    url.searchParams.set('id_token', idToken);
    response = await fetch(url, {
      method: 'GET',
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(10000)
    });
  } catch (error) {
    const unavailable = new Error('Google identity verification is temporarily unavailable.');
    unavailable.statusCode = 503;
    throw unavailable;
  }

  if (!response.ok) throw authenticationError();
  const claims = await response.json().catch(() => null);
  if (!claims) throw authenticationError();

  const issuerValid = ['accounts.google.com', 'https://accounts.google.com'].includes(claims.iss);
  const expiryValid = Number(claims.exp) * 1000 > Date.now();
  const audienceValid = claims.aud === clientId;
  const emailVerified = claims.email_verified === true || claims.email_verified === 'true';
  if (!issuerValid || !expiryValid || !audienceValid || !emailVerified || !claims.sub || !claims.email) {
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

  const tokens = await createSession(user);
  await user.update({ last_login_at: new Date() });
  const role = user.role ? user.role.name : (await Role.findByPk(user.role_id))?.name || null;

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