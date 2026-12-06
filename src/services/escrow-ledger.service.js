'use strict';

const { sequelize } = require('../config/database');
const { LedgerAccount, LedgerTransaction, LedgerEntry } = require('../models');
const { Transaction } = require('sequelize');

const fail = (statusCode, message) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
};

const ensureSystemAccount = async ({ code, name, type, currency }, transaction) => {
  const [account] = await LedgerAccount.findOrCreate({
    where: { account_code: code },
    defaults: {
      account_code: code,
      account_name: name,
      account_type: type,
      currency_code: currency,
      is_system: true
    },
    transaction
  });
  await LedgerAccount.findByPk(account.id, { transaction, lock: transaction.LOCK.UPDATE });
  if (account.currency_code !== currency || account.account_type !== type) {
    throw fail(409, `Ledger account configuration mismatch for ${code}.`);
  }
  return account;
};

const postJournal = async ({ referenceType, referenceId, description, currencyCode, entries }, options = {}) => {
  if (!referenceType || !referenceId || !/^[A-Z]{3}$/.test(currencyCode || '') || !Array.isArray(entries) || entries.length < 2) {
    throw fail(400, 'A journal reference, currency and at least two entries are required.');
  }
  const normalized = entries.map((entry) => ({
    accountCode: String(entry.accountCode),
    accountName: String(entry.accountName || entry.accountCode),
    accountType: String(entry.accountType),
    entryType: String(entry.entryType).toUpperCase(),
    amountMinor: Number(entry.amountMinor)
  }));
  if (normalized.some((entry) =>
    !entry.accountCode || !['ASSET', 'LIABILITY', 'EQUITY', 'REVENUE', 'EXPENSE'].includes(entry.accountType) ||
    !['DEBIT', 'CREDIT'].includes(entry.entryType) ||
    !Number.isSafeInteger(entry.amountMinor) || entry.amountMinor <= 0
  )) throw fail(400, 'Journal entries contain an invalid account, entry type or amount.');

  const debit = normalized.filter((entry) => entry.entryType === 'DEBIT').reduce((sum, entry) => sum + entry.amountMinor, 0);
  const credit = normalized.filter((entry) => entry.entryType === 'CREDIT').reduce((sum, entry) => sum + entry.amountMinor, 0);
  if (!Number.isSafeInteger(debit) || !Number.isSafeInteger(credit) || debit !== credit) {
    throw fail(400, 'Journal is not balanced. Total debits must equal total credits.');
  }

  return sequelize.transaction({
    isolationLevel: Transaction.ISOLATION_LEVELS.SERIALIZABLE,
    ...(options.transaction ? { transaction: options.transaction } : {})
  }, async (transaction) => {
    // Lock only the journal row. Joining entries/accounts in this locking
    // query makes Sequelize generate a PostgreSQL subquery whose aliases are
    // not visible to its outer scope. Ledger entries are immutable once posted,
    // so they can be loaded separately after the journal row is locked.
    const existing = await LedgerTransaction.findOne({
      where: { reference_type: referenceType, reference_id: String(referenceId) },
      transaction,
      lock: transaction.LOCK.UPDATE
    });
    if (existing) {
      if (existing.currency_code !== currencyCode || existing.status !== 'POSTED') {
        throw fail(409, 'Journal reference already exists with a different currency or invalid status.');
      }
      const existingEntries = await LedgerEntry.findAll({
        where: { transaction_id: existing.id },
        include: [{
          model: LedgerAccount,
          as: 'account',
          required: true,
          attributes: ['account_code']
        }],
        transaction
      });
      const expectedFingerprint = normalized
        .map((entry) => `${entry.accountCode}:${entry.entryType}:${entry.amountMinor}`)
        .sort();
      const actualFingerprint = existingEntries
        .map((entry) => `${entry.account && entry.account.account_code}:${entry.entry_type}:${Number(entry.amount_minor)}`)
        .sort();
      if (expectedFingerprint.length !== actualFingerprint.length ||
          expectedFingerprint.some((entry, index) => entry !== actualFingerprint[index])) {
        throw fail(409, 'Journal reference already exists with different ledger entries. Manual financial review is required.');
      }
      return { transaction: existing, alreadyPosted: true };
    }

    const accounts = new Map();
    // Lock ledger accounts in a stable order across every journal type.
    // This reduces deadlock risk when reservations and reversals overlap.
    const accountCodes = [...new Set(normalized.map((entry) => entry.accountCode))].sort();
    for (const accountCode of accountCodes) {
      const entry = normalized.find((item) => item.accountCode === accountCode);
      accounts.set(accountCode, await ensureSystemAccount({
        code: entry.accountCode,
        name: entry.accountName,
        type: entry.accountType,
        currency: currencyCode
      }, transaction));
    }

    if (Array.isArray(options.requiredBalances)) {
      for (const requirement of options.requiredBalances) {
        const account = accounts.get(requirement.accountCode);
        const accountEntries = await LedgerEntry.findAll({ where: { account_id: account.id }, transaction });
        const balance = accountEntries.reduce((total, entry) => total + (entry.entry_type === 'CREDIT' ? Number(entry.amount_minor) : -Number(entry.amount_minor)), 0);
        if (!Number.isSafeInteger(balance) || balance < requirement.minimumMinor) {
          throw fail(409, 'Insufficient balance in the required source ledger account for this refund or release.');
        }
      }
    }

    const journal = await LedgerTransaction.create({
      reference_type: referenceType,
      reference_id: String(referenceId),
      description,
      currency_code: currencyCode,
      status: 'POSTED'
    }, { transaction });

    await LedgerEntry.bulkCreate(normalized.map((entry) => ({
      transaction_id: journal.id,
      account_id: accounts.get(entry.accountCode).id,
      entry_type: entry.entryType,
      amount_minor: entry.amountMinor
    })), { transaction });

    const saved = await LedgerTransaction.findByPk(journal.id, {
      include: [{ model: LedgerEntry, as: 'entries' }],
      transaction
    });
    return { transaction: saved, alreadyPosted: false };
  });
};

const postPaymentToEscrow = ({ paymentId, amountMinor, currencyCode }) => {
  return postJournal({
    referenceType: 'PAYMENT_CAPTURE',
    referenceId: paymentId,
    description: `Verified payment ${paymentId} received into order escrow.`,
    currencyCode,
    entries: [
      { accountCode: `PAYMENT_CLEARING_${currencyCode}`, accountName: 'Payment provider clearing', accountType: 'ASSET', entryType: 'DEBIT', amountMinor },
      { accountCode: `ORDER_ESCROW_${currencyCode}`, accountName: 'Customer order escrow liability', accountType: 'LIABILITY', entryType: 'CREDIT', amountMinor }
    ]
  });
};

const refundFromEscrow = ({ refundId, amountMinor, currencyCode }, options = {}) => {
  return postJournal({
    referenceType: 'ORDER_REFUND',
    referenceId: refundId,
    description: `Refund ${refundId} reversed from order escrow.`,
    currencyCode,
    entries: [
      { accountCode: `ORDER_ESCROW_${currencyCode}`, accountName: 'Customer order escrow liability', accountType: 'LIABILITY', entryType: 'DEBIT', amountMinor },
      { accountCode: `PAYMENT_CLEARING_${currencyCode}`, accountName: 'Payment provider clearing', accountType: 'ASSET', entryType: 'CREDIT', amountMinor }
    ]
  }, { requiredBalances: [{ accountCode: `ORDER_ESCROW_${currencyCode}`, minimumMinor: Number(amountMinor) }], ...options });
};

const releaseEscrowToMerchant = ({ releaseId, amountMinor, currencyCode }, options = {}) => {
  return postJournal({
    referenceType: 'ESCROW_RELEASE',
    referenceId: releaseId,
    description: `Order escrow release ${releaseId} to merchant payable.`,
    currencyCode,
    entries: [
      { accountCode: `ORDER_ESCROW_${currencyCode}`, accountName: 'Customer order escrow liability', accountType: 'LIABILITY', entryType: 'DEBIT', amountMinor },
      { accountCode: `MERCHANT_PAYABLE_${currencyCode}`, accountName: 'Merchant payable', accountType: 'LIABILITY', entryType: 'CREDIT', amountMinor }
    ]
  }, { requiredBalances: [{ accountCode: `ORDER_ESCROW_${currencyCode}`, minimumMinor: Number(amountMinor) }], ...options });
};

const refundFromMerchantPayable = ({ refundId, amountMinor, currencyCode }, options = {}) => {
  return postJournal({
    referenceType: 'POST_RELEASE_REFUND',
    referenceId: refundId,
    description: `Post-release refund ${refundId} recovered from merchant payable.`,
    currencyCode,
    entries: [
      { accountCode: `MERCHANT_PAYABLE_${currencyCode}`, accountName: 'Merchant payable', accountType: 'LIABILITY', entryType: 'DEBIT', amountMinor },
      { accountCode: `PAYMENT_CLEARING_${currencyCode}`, accountName: 'Payment provider clearing', accountType: 'ASSET', entryType: 'CREDIT', amountMinor }
    ]
  }, { requiredBalances: [{ accountCode: `MERCHANT_PAYABLE_${currencyCode}`, minimumMinor: Number(amountMinor) }], ...options });
};


const releaseSupplierPayoutReservation = ({ payoutId, amountMinor, currencyCode }, options = {}) => {
  return postJournal({
    referenceType: 'SUPPLIER_PAYOUT_RESERVATION_RELEASE',
    referenceId: payoutId,
    description: `Unsent supplier payout reservation ${payoutId} returned to merchant payable.`,
    currencyCode,
    entries: [
      { accountCode: `SUPPLIER_PAYOUT_PENDING_${currencyCode}`, accountName: 'Approved supplier payouts pending transfer', accountType: 'LIABILITY', entryType: 'DEBIT', amountMinor },
      { accountCode: `MERCHANT_PAYABLE_${currencyCode}`, accountName: 'Merchant payable', accountType: 'LIABILITY', entryType: 'CREDIT', amountMinor }
    ]
  }, {
    requiredBalances: [{ accountCode: `SUPPLIER_PAYOUT_PENDING_${currencyCode}`, minimumMinor: Number(amountMinor) }],
    ...options
  });
};



const reverseSupplierPayoutSettlement = ({ payoutId, amountMinor, currencyCode }, options = {}) => {
  return postJournal({
    referenceType: 'SUPPLIER_PAYOUT_SETTLEMENT_REVERSAL',
    referenceId: payoutId,
    description: `Reversed supplier payout settlement ${payoutId} after Paystack returned the transfer funds.`,
    currencyCode,
    entries: [
      { accountCode: `PAYMENT_CLEARING_${currencyCode}`, accountName: 'Paystack balance and payment clearing', accountType: 'ASSET', entryType: 'DEBIT', amountMinor },
      { accountCode: `SUPPLIER_PAYOUT_PENDING_${currencyCode}`, accountName: 'Approved supplier payouts pending transfer', accountType: 'LIABILITY', entryType: 'CREDIT', amountMinor }
    ]
  }, options);
};

const settleSupplierPayout = ({ payoutId, amountMinor, currencyCode }, options = {}) => {
  return postJournal({
    referenceType: 'SUPPLIER_PAYOUT_SETTLEMENT',
    referenceId: payoutId,
    description: `Confirmed supplier bank transfer ${payoutId} settled from Paystack balance.`,
    currencyCode,
    entries: [
      { accountCode: `SUPPLIER_PAYOUT_PENDING_${currencyCode}`, accountName: 'Approved supplier payouts pending transfer', accountType: 'LIABILITY', entryType: 'DEBIT', amountMinor },
      { accountCode: `PAYMENT_CLEARING_${currencyCode}`, accountName: 'Paystack balance and payment clearing', accountType: 'ASSET', entryType: 'CREDIT', amountMinor }
    ]
  }, {
    requiredBalances: [{ accountCode: `SUPPLIER_PAYOUT_PENDING_${currencyCode}`, minimumMinor: Number(amountMinor) }],
    ...options
  });
};

const reserveSupplierPayout = ({ payoutId, amountMinor, currencyCode }, options = {}) => {
  return postJournal({
    referenceType: 'SUPPLIER_PAYOUT_RESERVATION',
    referenceId: payoutId,
    description: `Approved supplier payout reservation ${payoutId}.`,
    currencyCode,
    entries: [
      { accountCode: `MERCHANT_PAYABLE_${currencyCode}`, accountName: 'Merchant payable', accountType: 'LIABILITY', entryType: 'DEBIT', amountMinor },
      { accountCode: `SUPPLIER_PAYOUT_PENDING_${currencyCode}`, accountName: 'Approved supplier payouts pending transfer', accountType: 'LIABILITY', entryType: 'CREDIT', amountMinor }
    ]
  }, {
    requiredBalances: [{ accountCode: `MERCHANT_PAYABLE_${currencyCode}`, minimumMinor: Number(amountMinor) }],
    ...options
  });
};

module.exports = { reserveSupplierPayout, releaseSupplierPayoutReservation, settleSupplierPayout, reverseSupplierPayoutSettlement, postJournal, postPaymentToEscrow, refundFromEscrow, refundFromMerchantPayable, releaseEscrowToMerchant };
