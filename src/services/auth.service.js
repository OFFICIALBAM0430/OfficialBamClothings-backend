const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { User, Role, EmailVerificationToken, AuthSession } = require('../models');
const { sendTransactionalEmail, escapeHtml } = require('../config/email');

const hashToken = (token) => crypto.createHash('sha256').update(token).digest('hex');
const accessSecret = () => {
  if (!process.env.JWT_ACCESS_SECRET) throw new Error('JWT_ACCESS_SECRET is not configured');
  return process.env.JWT_ACCESS_SECRET;
};
const refreshSecret = () => {
  if (!process.env.JWT_REFRESH_SECRET) throw new Error('JWT_REFRESH_SECRET is not configured');
  return process.env.JWT_REFRESH_SECRET;
};

const makeVerificationEmail = (user, rawToken) => {
  const baseUrl = (process.env.FRONTEND_URL || '').replace(/\/$/, '');
  if (!baseUrl) throw new Error('FRONTEND_URL is required to build the email verification link');
  const link = `${baseUrl}/verify-email?token=${encodeURIComponent(rawToken)}`;
  const name = escapeHtml(user.first_name);
  return {
    subject: 'Verify your OfficialBamClothings account',
    htmlContent: `<!doctype html><html><body style="font-family:Arial,sans-serif;color:#101F3D"><h2>Welcome to OfficialBamClothings, ${name}.</h2><p>Please verify your email address to activate your account.</p><p><a href="${link}" style="background:#101F3D;color:#fff;padding:12px 20px;text-decoration:none">Verify email address</a></p><p>This link expires in 30 minutes and can only be used once.</p><p>If you did not create this account, you can ignore this email.</p></body></html>`,
    textContent: `Welcome to OfficialBamClothings, ${user.first_name}. Verify your email using this link: ${link}. This link expires in 30 minutes and can only be used once.`
  };
};

const createVerificationToken = async (user, transaction) => {
  const rawToken = crypto.randomBytes(32).toString('hex');
  await EmailVerificationToken.create({
    user_id: user.id,
    token_hash: hashToken(rawToken),
    expires_at: new Date(Date.now() + 30 * 60 * 1000)
  }, { transaction });
  return rawToken;
};

const sendVerification = async (user, rawToken) => {
  const email = makeVerificationEmail(user, rawToken);
  return sendTransactionalEmail({
    to: user.email,
    toName: `${user.first_name} ${user.last_name}`,
    ...email,
    tags: ['account-verification']
  });
};

const register = async (input) => {
  const existing = await User.findOne({ where: { email: input.email } });
  if (existing) {
    const error = new Error('An account with this email already exists.');
    error.statusCode = 409;
    throw error;
  }
  if (input.phone) {
    const phoneExists = await User.findOne({ where: { phone: input.phone } });
    if (phoneExists) {
      const error = new Error('An account with this phone number already exists.');
      error.statusCode = 409;
      throw error;
    }
  }

  // Public registration always creates CUSTOMER accounts. Admin roles are assigned
  // only through a trusted administrative provisioning process.
  const customerRole = await Role.findOne({ where: { name: 'CUSTOMER' } });
  if (!customerRole) throw new Error('CUSTOMER role is missing. Run the role seeder first.');

  const password_hash = await bcrypt.hash(input.password, 12);
  const created = await User.sequelize.transaction(async (transaction) => {
    const user = await User.create({
      role_id: customerRole.id,
      first_name: input.first_name,
      last_name: input.last_name,
      email: input.email,
      phone: input.phone || null,
      password_hash,
      status: 'PENDING_VERIFICATION'
    }, { transaction });
    const rawToken = await createVerificationToken(user, transaction);
    return { user, rawToken };
  });

  await sendVerification(created.user, created.rawToken);
  return {
    user: {
      id: created.user.id,
      first_name: created.user.first_name,
      last_name: created.user.last_name,
      email: created.user.email
    }
  };
};

const resendVerification = async (email) => {
  const user = await User.findOne({ where: { email, status: 'PENDING_VERIFICATION' } });
  // Same response whether the address exists or not, to avoid account enumeration.
  if (!user) return { accepted: true };

  const created = await User.sequelize.transaction(async (transaction) => {
    await EmailVerificationToken.update(
      { used_at: new Date() },
      { where: { user_id: user.id, used_at: null }, transaction }
    );
    const rawToken = await createVerificationToken(user, transaction);
    return rawToken;
  });
  await sendVerification(user, created);
  return { accepted: true };
};

const verifyEmail = async (rawToken) => {
  const token = await EmailVerificationToken.findOne({
    where: { token_hash: hashToken(rawToken), used_at: null }
  });
  if (!token || new Date(token.expires_at).getTime() <= Date.now()) {
    const error = new Error('Verification token is invalid, expired, or already used.');
    error.statusCode = 400;
    throw error;
  }

  await User.sequelize.transaction(async (transaction) => {
    const lockedToken = await EmailVerificationToken.findByPk(token.id, {
      transaction,
      lock: transaction.LOCK.UPDATE
    });
    if (!lockedToken || lockedToken.used_at || new Date(lockedToken.expires_at).getTime() <= Date.now()) {
      const error = new Error('Verification token is invalid, expired, or already used.');
      error.statusCode = 400;
      throw error;
    }
    await User.update(
      { status: 'ACTIVE', email_verified_at: new Date() },
      { where: { id: lockedToken.user_id, status: 'PENDING_VERIFICATION' }, transaction }
    );
    lockedToken.used_at = new Date();
    await lockedToken.save({ transaction });
  });
  return { verified: true };
};

const signAccessToken = (user, sessionId) => jwt.sign(
  { sub: String(user.id), sid: sessionId, token_use: 'access' },
  accessSecret(),
  {
    expiresIn: process.env.ACCESS_TOKEN_EXPIRES_IN || '15m',
    issuer: 'officialbamclothings-api',
    audience: 'officialbamclothings-client'
  }
);

const signRefreshToken = (user, sessionId) => jwt.sign(
  { sub: String(user.id), sid: sessionId, token_use: 'refresh' },
  refreshSecret(),
  {
    expiresIn: process.env.REFRESH_TOKEN_EXPIRES_IN || '7d',
    issuer: 'officialbamclothings-api',
    audience: 'officialbamclothings-client'
  }
);

const createSession = async (user, transaction = null) => {
  const sessionId = crypto.randomUUID();
  const refreshToken = signRefreshToken(user, sessionId);
  const decoded = jwt.decode(refreshToken);
  await AuthSession.create({
    id: sessionId,
    user_id: user.id,
    refresh_token_hash: hashToken(refreshToken),
    expires_at: new Date(decoded.exp * 1000)
  }, transaction ? { transaction } : {});
  return {
    access_token: signAccessToken(user, sessionId),
    refresh_token: refreshToken,
    token_type: 'Bearer',
    access_expires_in: process.env.ACCESS_TOKEN_EXPIRES_IN || '15m',
    refresh_expires_in: process.env.REFRESH_TOKEN_EXPIRES_IN || '7d'
  };
};


const makePasswordResetEmail = (user, rawToken) => {
  const baseUrl = (process.env.FRONTEND_URL || '').replace(/\/$/, '');
  if (!baseUrl) throw new Error('FRONTEND_URL is required to build the password reset link');
  const link = `${baseUrl}/reset-password?token=${encodeURIComponent(rawToken)}`;
  return {
    subject: 'Reset your OfficialBamClothings password',
    htmlContent: `<!doctype html><html><body style="font-family:Arial,sans-serif;color:#101F3D"><h2>Password reset request</h2><p>Hello ${escapeHtml(user.first_name)},</p><p>Use the link below to choose a new password. The link expires in 30 minutes and can only be used once.</p><p><a href="${link}" style="background:#101F3D;color:#fff;padding:12px 20px;text-decoration:none">Reset password</a></p><p>If you did not request this, ignore this email. Your password will not change.</p></body></html>`,
    textContent: `Reset your OfficialBamClothings password using this link: ${link}. The link expires in 30 minutes and can only be used once.`
  };
};

const requestPasswordReset = async (email) => {
  const user = await User.findOne({ where: { email, status: 'ACTIVE' } });
  if (!user) return { accepted: true };
  const { PasswordResetToken } = require('../models');
  const rawToken = crypto.randomBytes(32).toString('hex');
  await User.sequelize.transaction(async (transaction) => {
    await PasswordResetToken.update({ used_at: new Date() }, {
      where: { user_id: user.id, used_at: null }, transaction
    });
    await PasswordResetToken.create({
      user_id: user.id,
      token_hash: hashToken(rawToken),
      expires_at: new Date(Date.now() + 30 * 60 * 1000)
    }, { transaction });
  });
  const emailPayload = makePasswordResetEmail(user, rawToken);
  await sendTransactionalEmail({
    to: user.email,
    toName: `${user.first_name} ${user.last_name}`,
    ...emailPayload,
    tags: ['password-reset']
  });
  return { accepted: true };
};

const resetPassword = async (rawToken, newPassword) => {
  const { PasswordResetToken } = require('../models');
  const token = await PasswordResetToken.findOne({
    where: { token_hash: hashToken(rawToken), used_at: null }
  });
  if (!token || new Date(token.expires_at).getTime() <= Date.now()) {
    const error = new Error('Password reset link is invalid, expired, or already used.');
    error.statusCode = 400;
    throw error;
  }
  const passwordHash = await bcrypt.hash(newPassword, 12);
  await User.sequelize.transaction(async (transaction) => {
    const locked = await PasswordResetToken.findByPk(token.id, {
      transaction, lock: transaction.LOCK.UPDATE
    });
    if (!locked || locked.used_at || new Date(locked.expires_at).getTime() <= Date.now()) {
      const error = new Error('Password reset link is invalid, expired, or already used.');
      error.statusCode = 400;
      throw error;
    }
    await User.update({ password_hash: passwordHash }, { where: { id: locked.user_id }, transaction });
    locked.used_at = new Date();
    await locked.save({ transaction });
    await PasswordResetToken.update({ used_at: new Date() }, {
      where: { user_id: locked.user_id, used_at: null }, transaction
    });
    await AuthSession.update({ revoked_at: new Date() }, {
      where: { user_id: locked.user_id, revoked_at: null }, transaction
    });
  });
  return { password_reset: true, sessions_revoked: true };
};

const changePassword = async (userId, currentPassword, newPassword) => {
  const user = await User.findByPk(userId);
  if (!user || !user.password_hash || !(await bcrypt.compare(currentPassword, user.password_hash))) {
    const error = new Error('Current password is incorrect.');
    error.statusCode = 400;
    throw error;
  }
  const passwordHash = await bcrypt.hash(newPassword, 12);
  await User.sequelize.transaction(async (transaction) => {
    await user.update({ password_hash: passwordHash }, { transaction });
    await AuthSession.update({ revoked_at: new Date() }, {
      where: { user_id: user.id, revoked_at: null }, transaction
    });
  });
  return { password_changed: true, sessions_revoked: true };
};

const updateProfile = async (userId, input) => {
  const user = await User.findByPk(userId);
  if (!user) {
    const error = new Error('Account not found.');
    error.statusCode = 404;
    throw error;
  }
  const updates = {};
  if (input.first_name !== undefined) updates.first_name = input.first_name;
  if (input.last_name !== undefined) updates.last_name = input.last_name;
  if (input.phone !== undefined) {
    if (input.phone) {
      const duplicate = await User.findOne({ where: { phone: input.phone } });
      if (duplicate && String(duplicate.id) !== String(user.id)) {
        const error = new Error('This phone number is already in use.');
        error.statusCode = 409;
        throw error;
      }
    }
    updates.phone = input.phone || null;
  }
  await user.update(updates);
  return {
    id: user.id, first_name: user.first_name, last_name: user.last_name,
    email: user.email, phone: user.phone
  };
};

const login = async ({ email, password }) => {
  const user = await User.findOne({
    where: { email },
    include: [{ model: Role, as: 'role', attributes: ['name'] }]
  });
  const passwordMatches = user && user.password_hash ? await bcrypt.compare(password, user.password_hash) : false;
  if (!user || !passwordMatches) {
    const error = new Error('Invalid email or password.');
    error.statusCode = 401;
    throw error;
  }
  if (user.status !== 'ACTIVE' || !user.email_verified_at) {
    const error = new Error('Please verify your email before signing in.');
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
      role: user.role ? user.role.name : null
    }
  };
};

const refresh = async (rawRefreshToken) => {
  let payload;
  try {
    payload = jwt.verify(rawRefreshToken, refreshSecret(), {
      issuer: 'officialbamclothings-api',
      audience: 'officialbamclothings-client'
    });
  } catch (error) {
    const invalid = new Error('Invalid or expired refresh token.');
    invalid.statusCode = 401;
    throw invalid;
  }
  if (payload.token_use !== 'refresh' || !payload.sid || !payload.sub) {
    const error = new Error('Invalid refresh token.');
    error.statusCode = 401;
    throw error;
  }

  const outcome = await User.sequelize.transaction(async (transaction) => {
    const session = await AuthSession.findByPk(payload.sid, {
      transaction,
      lock: transaction.LOCK.UPDATE
    });
    if (!session) return { invalid: true };

    const tokenMatches = session.refresh_token_hash === hashToken(rawRefreshToken);
    const sessionExpired = new Date(session.expires_at).getTime() <= Date.now();

    // A token from a session that was replaced, or a token that does not match
    // the stored hash, indicates refresh-token replay/tampering. A normally
    // logged-out or expired session is simply invalid and must not sign out
    // the user's other devices.
    if (!tokenMatches || session.replaced_by_session_id) {
      await AuthSession.update(
        { revoked_at: new Date() },
        { where: { user_id: session.user_id, revoked_at: null }, transaction }
      );
      return { reuseDetected: true };
    }
    if (session.revoked_at || sessionExpired) {
      return { invalid: true };
    }

    const user = await User.findByPk(session.user_id, {
      transaction,
      include: [{ model: Role, as: 'role', attributes: ['name'] }]
    });
    if (!user || user.status !== 'ACTIVE' || !user.email_verified_at || String(user.id) !== String(payload.sub)) {
      session.revoked_at = new Date();
      await session.save({ transaction });
      return { accountUnavailable: true };
    }

    const replacementId = crypto.randomUUID();
    const newRefreshToken = signRefreshToken(user, replacementId);
    const decoded = jwt.decode(newRefreshToken);
    await AuthSession.create({
      id: replacementId,
      user_id: user.id,
      refresh_token_hash: hashToken(newRefreshToken),
      expires_at: new Date(decoded.exp * 1000)
    }, { transaction });

    session.revoked_at = new Date();
    session.replaced_by_session_id = replacementId;
    await session.save({ transaction });

    return {
      tokens: {
        access_token: signAccessToken(user, replacementId),
        refresh_token: newRefreshToken,
        token_type: 'Bearer',
        access_expires_in: process.env.ACCESS_TOKEN_EXPIRES_IN || '15m',
        refresh_expires_in: process.env.REFRESH_TOKEN_EXPIRES_IN || '7d'
      }
    };
  });

  if (outcome.reuseDetected) {
    const error = new Error('Refresh token reuse detected. All sessions have been revoked; sign in again.');
    error.statusCode = 401;
    throw error;
  }
  if (outcome.invalid || outcome.accountUnavailable) {
    const error = new Error('Refresh session is no longer valid. Sign in again.');
    error.statusCode = 401;
    throw error;
  }
  return outcome.tokens;
};

const logoutAll = async (userId) => {
  await AuthSession.update(
    { revoked_at: new Date() },
    { where: { user_id: userId, revoked_at: null } }
  );
  return { logged_out_all_sessions: true };
};

const logout = async (sessionId, userId) => {
  const session = await AuthSession.findOne({ where: { id: sessionId, user_id: userId } });
  if (session && !session.revoked_at) {
    session.revoked_at = new Date();
    await session.save();
  }
  return { logged_out: true };
};

module.exports = { register, resendVerification, verifyEmail, login, refresh, logout, logoutAll, createSession, requestPasswordReset, resetPassword, changePassword, updateProfile };
