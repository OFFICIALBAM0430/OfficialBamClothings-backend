const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { User, Role, EmailVerificationToken } = require('../models');

const hashToken = (token) => crypto.createHash('sha256').update(token).digest('hex');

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

  const customerRole = await Role.findOne({ where: { name: 'CUSTOMER' } });
  if (!customerRole) throw new Error('CUSTOMER role is missing. Run the role seeder first.');

  const password_hash = await bcrypt.hash(input.password, 12);
  const rawToken = crypto.randomBytes(32).toString('hex');

  const result = await User.sequelize.transaction(async (transaction) => {
    const user = await User.create({
      role_id: customerRole.id,
      first_name: input.first_name,
      last_name: input.last_name,
      email: input.email,
      phone: input.phone || null,
      password_hash,
      status: 'PENDING_VERIFICATION'
    }, { transaction });

    await EmailVerificationToken.create({
      user_id: user.id,
      token_hash: hashToken(rawToken),
      expires_at: new Date(Date.now() + 30 * 60 * 1000)
    }, { transaction });

    return user;
  });

  return {
    user: { id: result.id, first_name: result.first_name, last_name: result.last_name, email: result.email },
    ...(process.env.NODE_ENV !== 'production' ? { development_verification_token: rawToken } : {})
  };
};

const verifyEmail = async (rawToken) => {
  const token = await EmailVerificationToken.findOne({
    where: { token_hash: hashToken(rawToken), used_at: null }
  });

  if (!token || new Date(token.expires_at).getTime() <= Date.now()) {
    const error = new Error('Verification token is invalid or expired.');
    error.statusCode = 400;
    throw error;
  }

  await User.sequelize.transaction(async (transaction) => {
    const lockedToken = await EmailVerificationToken.findByPk(token.id, {
      transaction,
      lock: transaction.LOCK.UPDATE
    });
    if (!lockedToken || lockedToken.used_at || new Date(lockedToken.expires_at).getTime() <= Date.now()) {
      const error = new Error('Verification token is invalid or expired.');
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

const login = async ({ email, password }) => {
  const user = await User.findOne({
    where: { email },
    include: [{ model: Role, as: 'role', attributes: ['name'] }]
  });

  const passwordMatches = user ? await bcrypt.compare(password, user.password_hash) : false;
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
  if (!process.env.JWT_SECRET) throw new Error('JWT_SECRET is not configured');

  const accessToken = jwt.sign(
    { sub: String(user.id), role: user.role ? user.role.name : null },
    process.env.JWT_SECRET,
    { expiresIn: process.env.JWT_EXPIRES_IN || '1h', issuer: 'officialbamclothings-api', audience: 'officialbamclothings-client' }
  );

  await user.update({ last_login_at: new Date() });

  return {
    access_token: accessToken,
    token_type: 'Bearer',
    expires_in: process.env.JWT_EXPIRES_IN || '1h',
    user: {
      id: user.id,
      first_name: user.first_name,
      last_name: user.last_name,
      email: user.email,
      role: user.role ? user.role.name : null
    }
  };
};

module.exports = { register, verifyEmail, login };
