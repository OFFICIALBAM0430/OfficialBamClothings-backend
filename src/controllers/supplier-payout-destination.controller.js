'use strict';

const service = require('../services/supplier-payout-destination.service');
const { recordFinancialAudit } = require('../services/financial-audit.service');

const banks = async (req, res, next) => {
  try {
    const data = await service.getBanks({ currency: req.destinationQuery.currency });
    return res.status(200).json({ success: true, data });
  } catch (error) { return next(error); }
};

const resolve = async (req, res, next) => {
  try {
    const data = await service.resolveSupplierBankAccount({
      supplierId: req.params.supplierId,
      accountNumber: req.body.account_number,
      bankCode: req.body.bank_code,
      currency: req.body.currency || 'NGN'
    });
    return res.status(200).json({
      success: true,
      message: 'Account resolved. Confirm the account name with the supplier before registering the recipient.',
      data
    });
  } catch (error) { return next(error); }
};

const register = async (req, res, next) => {
  try {
    const data = await service.registerSupplierBankDestination({
      supplierId: req.params.supplierId,
      accountNumber: req.body.account_number,
      bankCode: req.body.bank_code,
      confirmedAccountName: req.body.confirmed_account_name,
      currency: req.body.currency || 'NGN',
      adminUserId: req.user.id
    });
    await recordFinancialAudit({ req, action: 'SUPPLIER_BANK_DESTINATION_REGISTERED', entityType: 'SUPPLIER_BANK_DESTINATION', entityId: data.id, metadata: { status: data.status, currency_code: data.currency_code } });
    return res.status(201).json({
      success: true,
      message: 'Paystack recipient created. A different administrator must verify this destination before it can be used for supplier payouts.',
      data
    });
  } catch (error) {
    await recordFinancialAudit({ req, action: 'SUPPLIER_BANK_DESTINATION_REGISTRATION_FAILED', entityType: 'SUPPLIER', entityId: req.params.supplierId, outcome: 'FAILURE', metadata: { reason_code: Number.isInteger(error.statusCode) ? `HTTP_${error.statusCode}` : 'INTERNAL_ERROR' } });
    return next(error);
  }
};

const list = async (req, res, next) => {
  try {
    const data = await service.listSupplierBankDestinations(req.destinationQuery);
    return res.status(200).json({ success: true, data });
  } catch (error) { return next(error); }
};

const verify = async (req, res, next) => {
  try {
    const data = await service.verifySupplierBankDestination({
      destinationId: req.params.destinationId,
      adminUserId: req.user.id
    });
    await recordFinancialAudit({ req, action: 'SUPPLIER_BANK_DESTINATION_VERIFIED', entityType: 'SUPPLIER_BANK_DESTINATION', entityId: data.id, metadata: { status: data.status, currency_code: data.currency_code } });
    return res.status(200).json({
      success: true,
      message: 'Supplier bank destination verified. It is eligible for a separately approved payout; no transfer has been initiated.',
      data
    });
  } catch (error) {
    await recordFinancialAudit({ req, action: 'SUPPLIER_BANK_DESTINATION_VERIFICATION_FAILED', entityType: 'SUPPLIER_BANK_DESTINATION', entityId: req.params.destinationId, outcome: 'FAILURE', metadata: { reason_code: Number.isInteger(error.statusCode) ? `HTTP_${error.statusCode}` : 'INTERNAL_ERROR' } });
    return next(error);
  }
};

const revoke = async (req, res, next) => {
  try {
    const data = await service.revokeSupplierBankDestination({
      destinationId: req.params.destinationId,
      adminUserId: req.user.id,
      reason: req.body.reason
    });
    await recordFinancialAudit({ req, action: 'SUPPLIER_BANK_DESTINATION_REVOKED', entityType: 'SUPPLIER_BANK_DESTINATION', entityId: data.id, metadata: { status: data.status, reason_code: 'ADMIN_REVOKED' } });
    return res.status(200).json({ success: true, message: 'Supplier bank destination revoked.', data });
  } catch (error) {
    await recordFinancialAudit({ req, action: 'SUPPLIER_BANK_DESTINATION_REVOCATION_FAILED', entityType: 'SUPPLIER_BANK_DESTINATION', entityId: req.params.destinationId, outcome: 'FAILURE', metadata: { reason_code: Number.isInteger(error.statusCode) ? `HTTP_${error.statusCode}` : 'INTERNAL_ERROR' } });
    return next(error);
  }
};

module.exports = { banks, resolve, register, list, verify, revoke };
