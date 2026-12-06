'use strict';

const { Op } = require('sequelize');
const { Payment, Refund, MerchantRelease, LedgerAccount, LedgerEntry, LedgerTransaction, SupplierPayout, RefundReconciliationEvent } = require('../models');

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
    const key = `${refund.currency_code}:${refund.status}`;
    refundStatuses[key] ||= { currency_code: refund.currency_code, status: refund.status, count: 0, amount_minor: '0' };
    refundStatuses[key].count += 1;
    refundStatuses[key].amount_minor = (BigInt(refundStatuses[key].amount_minor) + BigInt(refund.amount_minor)).toString();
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
    ledger_account_net_movement_for_period: accountBalances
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


const getOperationalExceptions = async ({ now = new Date() } = {}) => {
  const currentTime = new Date(now);
  const refundCutoff = new Date(currentTime.getTime() - 10 * 60 * 1000);
  const payoutCutoff = new Date(currentTime.getTime() - 15 * 60 * 1000);

  const [payments, refunds, payouts] = await Promise.all([
    Payment.findAll({
      where: {
        [Op.or]: [
          { status: { [Op.in]: ['INITIATION_UNKNOWN', 'AMOUNT_MISMATCH'] } },
          { status: 'INITIATING', updated_at: { [Op.lte]: new Date(currentTime.getTime() - 5 * 60 * 1000) } }
        ]
      },
      attributes: ['id', 'order_id', 'provider_reference', 'amount_minor', 'currency_code', 'status', 'updated_at'],
      order: [['updated_at', 'ASC']],
      limit: 100
    }),
    Refund.findAll({
      where: {
        [Op.or]: [
          { status: { [Op.in]: ['INITIATION_UNKNOWN', 'NEEDS_ATTENTION'] } },
          {
            status: 'PROCESSING',
            provider_status: 'processed',
            updated_at: { [Op.lte]: refundCutoff }
          }
        ]
      },
      attributes: ['id', 'order_id', 'amount_minor', 'currency_code', 'status', 'provider_status', 'updated_at'],
      order: [['updated_at', 'ASC']],
      limit: 100
    }),
    require('../models').SupplierPayout.findAll({
      where: {
        [Op.or]: [
          { status: 'TRANSFER_UNKNOWN' },
          {
            status: { [Op.in]: ['TRANSFER_INITIATING', 'TRANSFER_FINALIZING', 'TRANSFER_PENDING', 'TRANSFER_OTP_REQUIRED'] },
            updated_at: { [Op.lte]: payoutCutoff }
          }
        ]
      },
      attributes: ['id', 'order_id', 'supplier_id', 'amount_minor', 'currency_code', 'status', 'transfer_status', 'updated_at'],
      order: [['updated_at', 'ASC']],
      limit: 100
    })
  ]);

  const ageMinutes = (value) => Math.max(0, Math.floor((currentTime.getTime() - new Date(value).getTime()) / 60000));
  const paymentItems = payments.map((item) => ({
    type: 'PAYMENT',
    id: String(item.id),
    order_id: String(item.order_id),
    provider_reference: item.provider_reference,
    amount_minor: String(item.amount_minor),
    currency_code: item.currency_code,
    status: item.status,
    age_minutes: ageMinutes(item.updated_at),
    severity: item.status === 'AMOUNT_MISMATCH' ? 'CRITICAL' : 'HIGH',
    updated_at: item.updated_at
  }));
  const refundItems = refunds.map((item) => ({
    type: 'REFUND',
    id: String(item.id),
    order_id: String(item.order_id),
    amount_minor: String(item.amount_minor),
    currency_code: item.currency_code,
    status: item.status,
    provider_status: item.provider_status,
    age_minutes: ageMinutes(item.updated_at),
    severity: item.status === 'INITIATION_UNKNOWN' || item.status === 'NEEDS_ATTENTION' ? 'HIGH' : 'MEDIUM',
    updated_at: item.updated_at
  }));
  const payoutItems = payouts.map((item) => ({
    type: 'SUPPLIER_PAYOUT',
    id: String(item.id),
    order_id: String(item.order_id),
    supplier_id: String(item.supplier_id),
    amount_minor: String(item.amount_minor),
    currency_code: item.currency_code,
    status: item.status,
    provider_status: item.transfer_status,
    age_minutes: ageMinutes(item.updated_at),
    severity: item.status === 'TRANSFER_UNKNOWN' ? 'CRITICAL' : 'HIGH',
    updated_at: item.updated_at
  }));
  const exceptions = [...paymentItems, ...refundItems, ...payoutItems]
    .sort((a, b) => new Date(a.updated_at) - new Date(b.updated_at));
  return {
    generated_at: currentTime.toISOString(),
    thresholds: {
      refund_local_finalization_minutes: 10,
      supplier_transfer_stale_minutes: 15
    },
    counts: {
      total: exceptions.length,
      payments: paymentItems.length,
      refunds: refundItems.length,
      supplier_payouts: payoutItems.length,
      critical: exceptions.filter((item) => item.severity === 'CRITICAL').length,
      high: exceptions.filter((item) => item.severity === 'HIGH').length,
      medium: exceptions.filter((item) => item.severity === 'MEDIUM').length
    },
    exceptions
  };
};


const getAdminDashboard = async () => {
  const [summary, operational, payoutRows, releaseRows, reconciliationRows] = await Promise.all([
    module.exports.getSummary(),
    module.exports.getOperationalExceptions(),
    SupplierPayout.findAll({
      attributes: ['id', 'payout_reference', 'order_id', 'supplier_id', 'amount_minor', 'currency_code', 'status', 'transfer_status', 'created_at', 'updated_at'],
      order: [['created_at', 'DESC']],
      limit: 20
    }),
    MerchantRelease.findAll({
      attributes: ['id', 'order_id', 'amount_minor', 'currency_code', 'status', 'ledger_reference', 'released_at'],
      order: [['released_at', 'DESC']],
      limit: 20
    }),
    RefundReconciliationEvent.findAll({
      attributes: ['id', 'refund_id', 'admin_user_id', 'action', 'outcome', 'provider_status', 'created_at'],
      order: [['created_at', 'DESC']],
      limit: 20
    })
  ]);

  const payoutStatusCounts = {};
  for (const payout of payoutRows) {
    payoutStatusCounts[payout.status] = (payoutStatusCounts[payout.status] || 0) + 1;
  }

  return {
    generated_at: new Date().toISOString(),
    financial_summary: summary,
    operational_exceptions: operational,
    supplier_payouts: {
      recent: payoutRows.map((item) => ({
        id: String(item.id),
        payout_reference: item.payout_reference,
        order_id: String(item.order_id),
        supplier_id: String(item.supplier_id),
        amount_minor: String(item.amount_minor),
        currency_code: item.currency_code,
        status: item.status,
        transfer_status: item.transfer_status,
        created_at: item.created_at,
        updated_at: item.updated_at
      })),
      recent_count: payoutRows.length,
      status_counts_in_recent_20: payoutStatusCounts
    },
    merchant_releases: {
      recent: releaseRows.map((item) => ({
        id: String(item.id),
        order_id: String(item.order_id),
        amount_minor: String(item.amount_minor),
        currency_code: item.currency_code,
        status: item.status,
        ledger_reference: item.ledger_reference,
        released_at: item.released_at
      }))
    },
    refund_reconciliation_history: reconciliationRows.map((item) => ({
      id: String(item.id),
      refund_id: String(item.refund_id),
      admin_user_id: String(item.admin_user_id),
      action: item.action,
      outcome: item.outcome,
      provider_status: item.provider_status,
      created_at: item.created_at
    })),
    limitations: [
      'Dashboard figures represent internal application records, not confirmed Paystack bank settlements.',
      'Supplier payout status counts cover the 20 most recent payout records only.',
      'The dashboard is read-only and does not initiate refunds, approve payouts or send transfers.'
    ]
  };
};

module.exports = { getSummary, listLedgerTransactions, getOperationalExceptions, getAdminDashboard };
