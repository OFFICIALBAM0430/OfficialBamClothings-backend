'use strict';

const service = require('../services/supplier-transfer.service');

const initiate = async (req, res, next) => {
  try {
    const data = await service.initiateSupplierPayoutTransfer({
      payoutId: req.params.payoutId,
      adminUserId: req.user.id
    });
    return res.status(202).json({
      success: true,
      message: 'Paystack supplier transfer submitted. The payout remains reserved until a signed provider event or reconciliation confirms its final status.',
      data
    });
  } catch (error) { return next(error); }
};

const finalize = async (req, res, next) => {
  try {
    const data = await service.finalizeSupplierPayoutTransfer({
      payoutId: req.params.payoutId,
      adminUserId: req.user.id,
      otp: req.body.otp
    });
    return res.status(202).json({ success: true, message: 'Transfer OTP submitted. Await provider confirmation.', data });
  } catch (error) { return next(error); }
};

const reconcile = async (req, res, next) => {
  try {
    const data = await service.reconcileSupplierPayoutTransfer({ payoutId: req.params.payoutId });
    return res.status(200).json({ success: true, message: 'Paystack transfer status checked.', data });
  } catch (error) { return next(error); }
};

module.exports = { initiate, finalize, reconcile };
