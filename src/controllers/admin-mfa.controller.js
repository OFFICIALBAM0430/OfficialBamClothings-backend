'use strict';

const service = require('../services/admin-mfa.service');

const begin = async (req, res, next) => {
  try {
    const data = await service.beginEnrollment(req.user.id, req.body.current_password);
    return res.status(200).json({
      success: true,
      message: 'Scan the authenticator URI or enter the secret manually. Confirm with a current code within 10 minutes.',
      data
    });
  } catch (error) { return next(error); }
};
const confirm = async (req, res, next) => {
  try {
    const data = await service.confirmEnrollment(req.user.id, req.body.code);
    return res.status(200).json({ success: true, ...data });
  } catch (error) { return next(error); }
};
const challenge = async (req, res, next) => {
  try {
    const data = await service.verifyChallenge({
      userId: req.user.id,
      sessionId: req.user.sessionId,
      code: req.body.code
    });
    return res.status(200).json({ success: true, message: 'Finance step-up verification successful.', data });
  } catch (error) { return next(error); }
};
const status = async (req, res, next) => {
  try {
    const data = await service.getStatus(req.user.id);
    return res.status(200).json({ success: true, data });
  } catch (error) { return next(error); }
};
module.exports = { begin, confirm, challenge, status };
