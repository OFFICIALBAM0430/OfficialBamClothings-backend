'use strict';

const { Op, Transaction } = require('sequelize');
const { sequelize } = require('../config/database');
const { Supplier, SupplierPayoutDestination } = require('../models');
const paystack = require('./paystack-transfer.service');
const { enqueueFinancialAudit } = require('./financial-audit-outbox.service');

const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const normalizeName = (value) => String(value || '').trim().replace(/\s+/g, ' ').toLocaleUpperCase();

const getBanks = ({ currency }) => paystack.listBanks({ currency });

const resolveSupplierBankAccount = async ({ supplierId, accountNumber, bankCode, currency = 'NGN' }) => {
  const supplier = await Supplier.findByPk(supplierId);
  if (!supplier || supplier.status !== 'ACTIVE') throw fail(404, 'Active supplier not found.');
  const resolved = await paystack.resolveBankAccount({ accountNumber, bankCode, currency });
  return {
    supplier_id: supplier.id,
    account_name: resolved.account_name,
    account_number_last4: resolved.account_number_last4,
    bank_code: resolved.bank_code,
    currency_code: resolved.currency_code,
    confirmation_required: true
  };
};

const registerSupplierBankDestination = async ({
  supplierId, accountNumber, bankCode, confirmedAccountName, adminUserId, currency = 'NGN'
}) => {
  const supplier = await Supplier.findByPk(supplierId);
  if (!supplier || supplier.status !== 'ACTIVE') throw fail(404, 'Active supplier not found.');
  const existing = await SupplierPayoutDestination.findOne({
    where: {
      supplier_id: supplier.id,
      status: { [Op.in]: ['PENDING_VERIFICATION', 'ACTIVE'] }
    }
  });
  if (existing) throw fail(409, 'This supplier already has a pending or active payout destination. Revoke it before registering a replacement.');

  // Provider calls stay outside database transactions to avoid holding row locks
  // while waiting on Paystack. The database is rechecked before the recipient is saved.
  const resolved = await paystack.resolveBankAccount({ accountNumber, bankCode, currency });
  if (normalizeName(resolved.account_name) !== normalizeName(confirmedAccountName)) {
    throw fail(409, 'The confirmed account name does not match Paystack. Resolve the account again and confirm the exact returned name.');
  }
  const recipient = await paystack.createRecipient({
    accountNumber,
    bankCode,
    accountName: resolved.account_name,
    currency,
    supplierName: supplier.name
  });
  if (!recipient.recipient_code || recipient.active !== true) {
    throw fail(502, 'Paystack did not return an active transfer recipient. No destination was saved.');
  }
  const details = recipient.details || {};
  return sequelize.transaction({
    isolationLevel: Transaction.ISOLATION_LEVELS.SERIALIZABLE
  }, async (transaction) => {
    const lockedSupplier = await Supplier.findByPk(supplierId, { transaction, lock: transaction.LOCK.UPDATE });
    if (!lockedSupplier || lockedSupplier.status !== 'ACTIVE') throw fail(409, 'Supplier status changed during recipient registration.');
    const activeOrPending = await SupplierPayoutDestination.findOne({
      where: {
        supplier_id: supplierId,
        status: { [Op.in]: ['PENDING_VERIFICATION', 'ACTIVE'] }
      },
      transaction,
      lock: transaction.LOCK.UPDATE
    });
    if (activeOrPending) throw fail(409, 'A payout destination was registered concurrently. Review it before trying again.');
    const destination = await SupplierPayoutDestination.create({
      supplier_id: supplierId,
      provider: 'PAYSTACK',
      recipient_code: recipient.recipient_code,
      recipient_name: recipient.name || lockedSupplier.name,
      account_name: resolved.account_name,
      account_number_last4: resolved.account_number_last4,
      bank_code: String(bankCode),
      bank_name: details.bank_name || 'Verified bank',
      currency_code: String(currency).toUpperCase(),
      status: 'PENDING_VERIFICATION',
      created_by: adminUserId
    }, { transaction });
    await enqueueFinancialAudit({
      transaction, adminUserId, action: 'SUPPLIER_BANK_DESTINATION_REGISTERED',
      entityType: 'SUPPLIER_PAYOUT_DESTINATION', entityId: destination.id,
      metadata: { status: destination.status, currency_code: destination.currency_code }
    });
    return destination;
  });
};

const listSupplierBankDestinations = async ({ status, supplierId, limit = 25, offset = 0 } = {}) => {
  const where = {};
  if (status) where.status = status;
  if (supplierId) where.supplier_id = supplierId;
  const result = await SupplierPayoutDestination.findAndCountAll({
    where,
    include: [{ model: Supplier, as: 'supplier', attributes: ['id', 'name', 'status'] }],
    order: [['created_at', 'DESC']],
    limit,
    offset,
    distinct: true
  });
  return { total: result.count, limit, offset, data: result.rows };
};

const verifySupplierBankDestination = async ({ destinationId, adminUserId }) => {
  return sequelize.transaction(async (transaction) => {
    const destination = await SupplierPayoutDestination.findByPk(destinationId, {
      transaction,
      lock: transaction.LOCK.UPDATE
    });
    if (!destination) throw fail(404, 'Supplier bank destination not found.');
    if (destination.status !== 'PENDING_VERIFICATION') throw fail(409, 'Only pending supplier bank destinations can be verified.');
    if (String(destination.created_by) === String(adminUserId)) {
      throw fail(403, 'The administrator who registered this bank destination cannot verify it.');
    }
    const previousStatus = destination.status;
    await destination.update({
      status: 'ACTIVE',
      verified_by: adminUserId,
      verified_at: new Date()
    }, { transaction });
    await enqueueFinancialAudit({
      transaction, adminUserId, action: 'SUPPLIER_BANK_DESTINATION_VERIFIED',
      entityType: 'SUPPLIER_PAYOUT_DESTINATION', entityId: destination.id,
      metadata: { previous_status: previousStatus, status: destination.status, currency_code: destination.currency_code }
    });
    return destination;
  });
};

const revokeSupplierBankDestination = async ({ destinationId, adminUserId, reason }) => {
  return sequelize.transaction(async (transaction) => {
    const destination = await SupplierPayoutDestination.findByPk(destinationId, {
      transaction,
      lock: transaction.LOCK.UPDATE
    });
    if (!destination) throw fail(404, 'Supplier bank destination not found.');
    if (!['PENDING_VERIFICATION', 'ACTIVE'].includes(destination.status)) {
      throw fail(409, 'This supplier bank destination is already revoked.');
    }
    const previousStatus = destination.status;
    await destination.update({
      status: 'REVOKED',
      revoked_by: adminUserId,
      revoked_at: new Date(),
      revocation_reason: reason
    }, { transaction });
    await enqueueFinancialAudit({
      transaction, adminUserId, action: 'SUPPLIER_BANK_DESTINATION_REVOKED',
      entityType: 'SUPPLIER_PAYOUT_DESTINATION', entityId: destination.id,
      metadata: { previous_status: previousStatus, status: destination.status, reason_code: reason }
    });
    return destination;
  });
};

module.exports = {
  getBanks,
  resolveSupplierBankAccount,
  registerSupplierBankDestination,
  listSupplierBankDestinations,
  verifySupplierBankDestination,
  revokeSupplierBankDestination
};
