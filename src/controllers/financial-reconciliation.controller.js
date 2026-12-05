'use strict';

const service = require('../services/financial-reconciliation.service');

const summary = async (req, res, next) => {
  try {
    const data = await service.getSummary({
      from: req.query.from,
      to: req.query.to,
      currency: req.query.currency
    });
    return res.status(200).json({ success: true, data });
  } catch (error) { return next(error); }
};

const transactions = async (req, res, next) => {
  try {
    const data = await service.listLedgerTransactions({
      from: req.query.from,
      to: req.query.to,
      currency: req.query.currency,
      page: req.query.page,
      limit: req.query.limit
    });
    return res.status(200).json({ success: true, data });
  } catch (error) { return next(error); }
};


const exceptions = async (req, res, next) => {
  try {
    const data = await service.getOperationalExceptions();
    return res.status(200).json({ success: true, data });
  } catch (error) { return next(error); }
};

const dashboard = async (req, res, next) => {
  try {
    const data = await service.getAdminDashboard();
    return res.status(200).json({ success: true, data });
  } catch (error) { return next(error); }
};

module.exports = { summary, transactions, exceptions, dashboard };
