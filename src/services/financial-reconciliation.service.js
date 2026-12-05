'use strict';

const { Op } = require('sequelize');
const { Payment, Refund, MerchantRelease, LedgerAccount, LedgerEntry, LedgerTransaction } = require('../models');

const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const toMinorString = (value) => BigInt(value || 0).toString();

const dateFilter = (from, to, field = 'created_at') => {
  const where = {};
  if (from) where[field] = { ...(where[field] || {}), [Op.gte]: new Date(from) };
  if (to) where[field] = { ...(where[field] || {}), [Op.lte]: new Date(to) };
  return where;
};

const normalizeFilters = ({ from, to, currency }) => {
  if (from && Number.isNaN(Date.parse(from))) throw fail(400, 'The from date must be a valid ISO date.');
  if (to && Number.isNaN(Date.parse(to))) throw fail(400, 'The to date must be a valid ISO date.');
  if (from && to && new Date(from) > new Date(to)) throw fail(400, 'The from date cannot be later than the to date.');
  if (currency && !/^[A-Za-z]{3}$/.test(currency)) throw fail(400, 'Currency must be a three-letter ISO code.');
  return { from, to, currency: currency ? currency.toUpperCase() : null };
};

const sumAmounts = (rows) => rows.reduce((sum, row) => sum + BigInt(row.amount_minor || 0), 0n).toString();

const getSummary = async (input = {}) => {
  const filters = normalizeFilters(input);
  const currencyWhere = filters.currency ? { currency_code: filters.currency } : {};
  const paymentWhere = { ...currencyWhere, status: 'SUCCESS', ...dateFilter(filters.from, filters.to, 'verified_at') };
  const refundWhere = { ...currencyWhere, ...dateFilter(filters.from, filters.to) };
  const releaseWhere = { ...currencyWhere, ...dateFilter(filters.from, filters.to, 'released_at') };

  const [payments, refunds, releases, accounts, entries] = await Promise.all([
    Payment.findAll({ where: paymentWhere, attributes: ['amount_minor', 'currency_code', 'provider'] }),
    Refund.findAll({ where: refundWhere, attributes: ['amount_minor', 'currency_code', 'status'] }),
    MerchantRelease.findAll({ where: releaseWhere, attributes: ['amount_minor', 'currency_code', 'status'] }),
    LedgerAccount.findAll({ where: currencyWhere, attributes: ['id', 'account_code', 'account_name', 'account_type', 'currency_code'] }),
    LedgerEntry.findAll({
      include: [
        { model: LedgerAccount, as: 'account', required: true, where: currencyWhere, attributes: [] },
        { model: LedgerTransaction, as: 'transaction', required: true, where: dateFilter(filters.from, filters.to), attributes: [] }
      ],
      attributes: ['account_id', 'entry_type', 'amount_minor']
    })
  ]);

  const accountBalances = accounts.map((account) => {
    const balance = entries.filter((entry) => String(entry.account_id) === String(account.id))
      .reduce((total, entry) => total + (entry.entry_type === 'CREDIT' ? BigInt(entry.amount_minor) : -BigInt(entry.amount_minor)), 0n);
    return {
      account_code: account.account_code,
      account_name: account.account_name,
      account_type: account.account_type,
      currency_code: account.currency_code,
      balance_minor: balance.toString()
    };
  });

  const refundStatuses = {};
  for (const refund of refunds) {
    refundStatuses[refund.status] ||= { count: 0, amount_minor: '0' };
    refundStatuses[refund.status].count += 1;
    refundStatuses[refund.status].amount_minor = (BigInt(refundStatuses[refund.status].amount_minor) + BigInt(refund.amount_minor)).toString();
  }

  const groupByCurrency = (rows) => {
    const grouped = {};
    for (const row of rows) {
      const code = row.currency_code;
      grouped[code] ||= { count: 0, amount_minor: '0' };
      grouped[code].count += 1;
      grouped[code].amount_minor = (BigInt(grouped[code].amount_minor) + BigInt(row.amount_minor)).toString();
    }
    return grouped;
  };

  return {
    filters,
    note: 'These are internal application records. Paystack bank settlements are not confirmed or inferred by this report.',
    successful_payments: groupByCurrency(payments),
    refunds_by_status: refundStatuses,
    refunds_by_currency: groupByCurrency(refunds),
    merchant_releases_to_internal_payable: groupByCurrency(releases),
    ledger_account_balances: accountBalances
  };
};

const listLedgerTransactions = async (input = {}) => {
  const filters = normalizeFilters(input);
  const limit = Math.min(Math.max(Number.parseInt(input.limit, 10) || 25, 1), 100);
  const page = Math.max(Number.parseInt(input.page, 10) || 1, 1);
  const where = {
    ...(filters.currency ? { currency_code: filters.currency } : {}),
    ...dateFilter(filters.from, filters.to)
  };
  const result = await LedgerTransaction.findAndCountAll({
    where,
    include: [{
      model: LedgerEntry,
      as: 'entries',
      include: [{ model: LedgerAccount, as: 'account', attributes: ['account_code', 'account_name', 'account_type'] }]
    }],
    order: [['created_at', 'DESC'], ['id', 'DESC']],
    limit,
    offset: (page - 1) * limit,
    distinct: true
  });
  return {
    page,
    limit,
    total: result.count,
    total_pages: Math.ceil(result.count / limit),
    transactions: result.rows.map((transaction) => ({
      id: transaction.id,
      reference_type: transaction.reference_type,
      reference_id: transaction.reference_id,
      description: transaction.description,
      currency_code: transaction.currency_code,
      status: transaction.status,
      created_at: transaction.created_at,
      entries: transaction.entries.map((entry) => ({
        account_code: entry.account && entry.account.account_code,
        account_name: entry.account && entry.account.account_name,
        entry_type: entry.entry_type,
        amount_minor: String(entry.amount_minor)
      }))
    }))
  };
};

module.exports = { getSummary, listLedgerTransactions };
