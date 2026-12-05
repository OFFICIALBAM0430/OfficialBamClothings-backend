const authService = require('../services/auth.service');

const register = async (req, res, next) => {
  try {
    const result = await authService.register(req.body);
    return res.status(201).json({
      success: true,
      message: 'Account created. Verify your email to activate it.',
      data: result
    });
  } catch (error) {
    return next(error);
  }
};

const verifyEmail = async (req, res, next) => {
  try {
    const result = await authService.verifyEmail(req.body.token);
    return res.status(200).json({ success: true, message: 'Email verified successfully.', data: result });
  } catch (error) {
    return next(error);
  }
};

const login = async (req, res, next) => {
  try {
    const result = await authService.login(req.body);
    return res.status(200).json({ success: true, message: 'Login successful.', data: result });
  } catch (error) {
    return next(error);
  }
};

module.exports = { register, verifyEmail, login };
