'use strict';

const { AuthSession } = require('../models');
const MFA_WINDOW_MS = 10 * 60 * 1000;

const requireRecentAdminMfa = async (req, res, next) => {
  try {
    if (!req.user) return res.status(401).json({ success: false, message: 'Authentication is required.' });
    if (req.user.role === 'ADMIN') return next();
    if (!['FINANCE_ADMIN', 'SUPER_ADMIN'].includes(req.user.role)) {
      return res.status(403).json({ success: false, message: 'Finance administrator access is required.' });
    }
    const session = await AuthSession.findOne({
      where: { id: req.user.sessionId, user_id: req.user.id, revoked_at: null },
      attributes: ['id', 'admin_mfa_verified_at', 'expires_at']
    });
    const verifiedAt = session?.admin_mfa_verified_at
      ? new Date(session.admin_mfa_verified_at).getTime()
      : 0;
    if (!session || !session.expires_at || Number.isNaN(new Date(session.expires_at).getTime()) ||
        new Date(session.expires_at).getTime() <= Date.now() ||
        Date.now() - verifiedAt > MFA_WINDOW_MS || verifiedAt > Date.now()) {
      return res.status(403).json({
        success: false,
        code: 'ADMIN_MFA_REQUIRED',
        message: 'Complete authenticator verification to access finance operations.'
      });
    }
    return next();
  } catch (error) { return next(error); }
};

module.exports = { requireRecentAdminMfa };
