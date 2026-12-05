const jwt = require('jsonwebtoken');
const { User, Role, AuthSession } = require('../models');

const authenticate = async (req, res, next) => {
  try {
    const header = req.headers.authorization;
    if (!header || !header.startsWith('Bearer ')) {
      return res.status(401).json({ success: false, message: 'Authentication token is required.' });
    }

    const token = header.slice(7).trim();
    if (!token) return res.status(401).json({ success: false, message: 'Authentication token is required.' });
    if (!process.env.JWT_ACCESS_SECRET) throw new Error('JWT_ACCESS_SECRET is not configured');

    const payload = jwt.verify(token, process.env.JWT_ACCESS_SECRET, {
      issuer: 'officialbamclothings-api',
      audience: 'officialbamclothings-client'
    });

    if (payload.token_use !== 'access' || !payload.sid) {
      return res.status(401).json({ success: false, message: 'Invalid access token.' });
    }

    const session = await AuthSession.findOne({
      where: { id: payload.sid, user_id: payload.sub, revoked_at: null }
    });
    if (!session || new Date(session.expires_at).getTime() <= Date.now()) {
      return res.status(401).json({ success: false, message: 'Session has expired or been revoked. Sign in again.' });
    }

    const user = await User.findByPk(payload.sub, {
      attributes: ['id', 'role_id', 'first_name', 'last_name', 'email', 'status', 'email_verified_at'],
      include: [{ model: Role, as: 'role', attributes: ['name'] }]
    });
    if (!user || user.status !== 'ACTIVE' || !user.email_verified_at) {
      return res.status(401).json({ success: false, message: 'Account is unavailable or not verified.' });
    }

    // Role is loaded from the database on every request. Changing or disabling
    // an admin account takes effect immediately; JWT role claims are never trusted.
    req.user = {
      id: user.id,
      email: user.email,
      first_name: user.first_name,
      last_name: user.last_name,
      role: user.role ? user.role.name : null,
      sessionId: session.id
    };
    return next();
  } catch (error) {
    if (error.name === 'JsonWebTokenError' || error.name === 'TokenExpiredError' || error.name === 'NotBeforeError') {
      return res.status(401).json({ success: false, message: 'Invalid or expired authentication token.' });
    }
    return next(error);
  }
};

const authorize = (...allowedRoles) => (req, res, next) => {
  if (!req.user) return res.status(401).json({ success: false, message: 'Authentication is required.' });
  if (!allowedRoles.includes(req.user.role)) {
    return res.status(403).json({ success: false, message: 'You do not have permission to perform this action.' });
  }
  return next();
};

module.exports = { authenticate, authorize };
