const authService = require('../services/auth.service');
const googleAuthService = require('../services/google-auth.service');

const register = async (req, res, next) => {
  try {
    const result = await authService.register(req.body);
    return res.status(201).json({
      success: true,
      message: 'Account created. A verification email has been sent.',
      data: result
    });
  } catch (error) { return next(error); }
};

const verifyEmail = async (req, res, next) => {
  try {
    const result = await authService.verifyEmail(req.body.token);
    return res.status(200).json({ success: true, message: 'Email verified successfully.', data: result });
  } catch (error) { return next(error); }
};

const resendVerification = async (req, res, next) => {
  try {
    await authService.resendVerification(req.body.email);
    return res.status(200).json({
      success: true,
      message: 'If the account requires verification, a new verification email has been sent.'
    });
  } catch (error) { return next(error); }
};

const login = async (req, res, next) => {
  try {
    const result = await authService.login(req.body);
    return res.status(200).json({ success: true, message: 'Login successful.', data: result });
  } catch (error) { return next(error); }
};

const googleSignIn = async (req, res, next) => {
  try {
    const result = await googleAuthService.signInWithGoogle(req.body.id_token);
    return res.status(200).json({ success: true, message: 'Google sign-in successful.', data: result });
  } catch (error) { return next(error); }
};

const refresh = async (req, res, next) => {
  try {
    const result = await authService.refresh(req.body.refresh_token);
    return res.status(200).json({ success: true, message: 'Tokens rotated successfully.', data: result });
  } catch (error) { return next(error); }
};

const logoutAll = async (req, res, next) => {
  try {
    await authService.logoutAll(req.user.id);
    return res.status(200).json({ success: true, message: 'All active sessions have been revoked. Sign in again on each device.' });
  } catch (error) { return next(error); }
};

const logout = async (req, res, next) => {
  try {
    await authService.logout(req.user.sessionId, req.user.id);
    return res.status(200).json({ success: true, message: 'Logged out successfully. This session has been revoked.' });
  } catch (error) { return next(error); }
};

module.exports = { register, verifyEmail, resendVerification, login, googleSignIn, refresh, logout, logoutAll };