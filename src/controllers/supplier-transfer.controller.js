'use strict';

const service = require('../services/supplier-transfer.service');
const { recordFinancialAudit } = require('../services/financial-audit.service');

const initiate = async (req, res, next) => {
  try {
    const data = await service.initiateSupplierPayoutTransfer({
      payoutId: req.params.payoutId,
      adminUserId: req.user.id
    });
    await recordFinancialAudit({ req, action: 'SUPPLIER_TRANSFER_INITIATED', entityType: 'SUPPLIER_PAYOUT', entityId: req.params.payoutId, metadata: { status: data.status, transfer_reference: data.transfer_reference } });
    return res.status(202).json({
      success: true,
      message: 'Paystack supplier transfer submitted. The payout remains reserved until a signed provider event or reconciliation confirms its final status.',
      data
    });
  } catch (error) {
    await recordFinancialAudit({ req, action: 'SUPPLIER_TRANSFER_INITIATION_FAILED', entityType: 'SUPPLIER_PAYOUT', entityId: req.params.payoutId, outcome: 'FAILURE', metadata: { reason_code: Number.isInteger(error.statusCode) ? `HTTP_${error.statusCode}` : 'INTERNAL_ERROR' } });
    return next(error);
  }
};

const finalize = async (req, res, next) => {
  try {
    const data = await service.finalizeSupplierPayoutTransfer({
      payoutId: req.params.payoutId,
      adminUserId: req.user.id,
      otp: req.body.otp
    });
    await recordFinancialAudit({ req, action: 'SUPPLIER_TRANSFER_FINALIZATION_SUBMITTED', entityType: 'SUPPLIER_PAYOUT', entityId: req.params.payoutId, metadata: { status: data.status } });
    return res.status(202).json({ success: true, message: 'Transfer OTP submitted. Await provider confirmation.', data });
  } catch (error) {
    await recordFinancialAudit({ req, action: 'SUPPLIER_TRANSFER_FINALIZATION_FAILED', entityType: 'SUPPLIER_PAYOUT', entityId: req.params.payoutId, outcome: 'FAILURE', metadata: { reason_code: Number.isInteger(error.statusCode) ? `HTTP_${error.statusCode}` : 'INTERNAL_ERROR' } });
    return next(error);
  }
};

const reconcile = async (req, res, next) => {
  try {
    const data = await service.reconcileSupplierPayoutTransfer({ payoutId: req.params.payoutId });
    await recordFinancialAudit({ req, action: 'SUPPLIER_TRANSFER_RECONCILED', entityType: 'SUPPLIER_PAYOUT', entityId: req.params.payoutId, metadata: { status: data.status, transfer_status: data.transfer_status } });
    return res.status(200).json({ success: true, message: 'Paystack transfer status checked.', data });
  } catch (error) {
    await recordFinancialAudit({ req, action: 'SUPPLIER_TRANSFER_RECONCILIATION_FAILED', entityType: 'SUPPLIER_PAYOUT', entityId: req.params.payoutId, outcome: 'FAILURE', metadata: { reason_code: Number.isInteger(error.statusCode) ? `HTTP_${error.statusCode}` : 'INTERNAL_ERROR' } });
    return next(error);
  }
};

module.exports = { initiate, finalize, reconcile };
