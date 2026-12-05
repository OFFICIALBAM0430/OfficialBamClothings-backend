'use strict';

const service = require('../services/supplier-payout.service');
const { recordFinancialAudit } = require('../services/financial-audit.service');

const createRequest = async (req, res, next) => {
  try {
    const payout = await service.createSupplierPayoutRequest({
      orderId: req.params.orderId,
      supplierId: req.body.supplier_id,
      adminUserId: req.user.id
    });
    await recordFinancialAudit({ req, action: 'SUPPLIER_PAYOUT_REQUESTED', entityType: 'SUPPLIER_PAYOUT', entityId: payout.id, metadata: { status: payout.status, amount_minor: payout.amount_minor, currency_code: payout.currency_code } });
    return res.status(201).json({
      success: true,
      message: 'Supplier payout request created and is awaiting approval by a different administrator. No bank transfer has been initiated.',
      data: payout
    });
  } catch (error) {
    await recordFinancialAudit({ req, action: 'SUPPLIER_PAYOUT_REQUEST_FAILED', entityType: 'ORDER', entityId: req.params.orderId, outcome: 'FAILURE', metadata: { reason_code: Number.isInteger(error.statusCode) ? `HTTP_${error.statusCode}` : 'INTERNAL_ERROR' } });
    return next(error);
  }
};

const list = async (req, res, next) => {
  try {
    const result = await service.listSupplierPayouts({
      status: (req.supplierPayoutQuery || req.query).status,
      limit: (req.supplierPayoutQuery || req.query).limit ? Number((req.supplierPayoutQuery || req.query).limit) : 25,
      offset: (req.supplierPayoutQuery || req.query).offset ? Number((req.supplierPayoutQuery || req.query).offset) : 0
    });
    return res.status(200).json({ success: true, data: result });
  } catch (error) { return next(error); }
};

const approve = async (req, res, next) => {
  try {
    const payout = await service.approveSupplierPayout({
      payoutId: req.params.payoutId,
      adminUserId: req.user.id,
      approvalNote: req.body.approval_note || null
    });
    await recordFinancialAudit({ req, action: 'SUPPLIER_PAYOUT_APPROVED', entityType: 'SUPPLIER_PAYOUT', entityId: payout.id, metadata: { status: payout.status, amount_minor: payout.amount_minor, currency_code: payout.currency_code } });
    return res.status(200).json({
      success: true,
      message: 'Supplier payout approved. It is awaiting the separate Paystack transfer integration; no money has been sent.',
      data: payout
    });
  } catch (error) {
    await recordFinancialAudit({ req, action: 'SUPPLIER_PAYOUT_APPROVAL_FAILED', entityType: 'SUPPLIER_PAYOUT', entityId: req.params.payoutId, outcome: 'FAILURE', metadata: { reason_code: Number.isInteger(error.statusCode) ? `HTTP_${error.statusCode}` : 'INTERNAL_ERROR' } });
    return next(error);
  }
};

const reject = async (req, res, next) => {
  try {
    const payout = await service.rejectSupplierPayout({
      payoutId: req.params.payoutId,
      adminUserId: req.user.id,
      rejectionReason: req.body.rejection_reason
    });
    await recordFinancialAudit({ req, action: 'SUPPLIER_PAYOUT_REJECTED', entityType: 'SUPPLIER_PAYOUT', entityId: payout.id, metadata: { status: payout.status, reason_code: 'ADMIN_REJECTION' } });
    return res.status(200).json({ success: true, message: 'Supplier payout request rejected.', data: payout });
  } catch (error) {
    await recordFinancialAudit({ req, action: 'SUPPLIER_PAYOUT_REJECTION_FAILED', entityType: 'SUPPLIER_PAYOUT', entityId: req.params.payoutId, outcome: 'FAILURE', metadata: { reason_code: Number.isInteger(error.statusCode) ? `HTTP_${error.statusCode}` : 'INTERNAL_ERROR' } });
    return next(error);
  }
};

module.exports = { createRequest, list, approve, reject };
