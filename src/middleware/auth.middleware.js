const jwt = require('jsonwebtoken');
const { User, Role } = require('../models');

const authenticate = async (req, res, next) => {
  try {
    const header = req.headers.authorization;
    if (!header || !header.startsWith('Bearer ')) {
      return res.status(401).json({ success: false, message: 'Authentication token is required.' });
    }

    const token = header.slice(7).trim();
    if (!token) {
      return res.status(401).json({ success: false, message: 'Authentication token is required.' });
    }

    if (!process.env.JWT_SECRET) {
      throw new Error('JWT_SECRET is not configured');
    }

    const payload = jwt.verify(token, process.env.JWT_SECRET, {
      issuer: 'officialbamclothings-api',
      audience: 'officialbamclothings-client'
    });
    const user = await User.findByPk(payload.sub, {
      attributes: ['id', 'role_id', 'first_name', 'last_name', 'email', 'status', 'email_verified_at'],
      include: [{ model: Role, as: 'role', attributes: ['name'] }]
    });

    if (!user || user.status !== 'ACTIVE' || !user.email_verified_at) {
      return res.status(401).json({ success: false, message: 'Account is unavailable or not verified.' });
    }

    req.user = {
      id: user.id,
      email: user.email,
      first_name: user.first_name,
      last_name: user.last_name,
      role: user.role ? user.role.name : null
    };
    return next();
  } catch (error) {
    if (error.name === 'JsonWebTokenError' || error.name === 'TokenExpiredError') {
      return res.status(401).json({ success: false, message: 'Invalid or expired authentication token.' });
    }
    return next(error);
  }
};

const authorize = (...allowedRoles) => (req, res, next) => {
  if (!req.user) {
    return res.status(401).json({ success: false, message: 'Authentication is required.' });
  }
  if (!allowedRoles.includes(req.user.role)) {
    return res.status(403).json({ success: false, message: 'You do not have permission to perform this action.' });
  }
  return next();
};

module.exports = { authenticate, authorize };
