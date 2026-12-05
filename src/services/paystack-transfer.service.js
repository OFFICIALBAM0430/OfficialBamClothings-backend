'use strict';

const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });

const request = async (path, options = {}) => {
  const secret = process.env.PAYSTACK_SECRET_KEY;
  if (!secret) throw fail(503, 'Paystack is not configured on the server.');
  let response;
  try {
    response = await fetch(`https://api.paystack.co${path}`, {
      ...options,
      headers: {
        Authorization: `Bearer ${secret}`,
        'Content-Type': 'application/json',
        ...(options.headers || {})
      },
      signal: AbortSignal.timeout(20000)
    });
  } catch {
    throw fail(502, 'Paystack could not be reached. No bank details were saved.');
  }
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || payload.status !== true) {
    const error = fail(502, 'Paystack could not complete the supplier bank operation.');
    error.providerStatus = response.status;
    throw error;
  }
  return payload.data;
};

const listBanks = async ({ currency = 'NGN' } = {}) => {
  const normalized = String(currency).toUpperCase();
  if (!['NGN', 'GHS', 'ZAR', 'KES'].includes(normalized)) {
    throw fail(422, 'Unsupported Paystack transfer currency.');
  }
  const data = await request(`/bank?currency=${encodeURIComponent(normalized)}&perPage=200`, { method: 'GET' });
  return (Array.isArray(data) ? data : []).filter((bank) => bank.active && !bank.is_deleted).map((bank) => ({
    name: bank.name,
    long_name: bank.longname || bank.name,
    code: String(bank.code),
    currency_code: normalized
  }));
};

const resolveBankAccount = async ({ accountNumber, bankCode, currency = 'NGN' }) => {
  const normalizedCurrency = String(currency).toUpperCase();
  if (normalizedCurrency !== 'NGN') {
    throw fail(422, 'This supplier bank-account verification flow currently supports NGN accounts only.');
  }
  if (!/^\d{10}$/.test(String(accountNumber))) throw fail(400, 'A valid 10-digit Nigerian bank account number is required.');
  if (!/^[A-Za-z0-9_-]{2,20}$/.test(String(bankCode))) throw fail(400, 'A valid bank code is required.');
  const query = new URLSearchParams({
    account_number: String(accountNumber),
    bank_code: String(bankCode)
  });
  const data = await request(`/bank/resolve?${query.toString()}`, { method: 'GET' });
  if (!data.account_name || String(data.account_number) !== String(accountNumber)) {
    throw fail(502, 'Paystack returned incomplete bank account verification details.');
  }
  return {
    account_name: String(data.account_name).trim(),
    account_number_last4: String(accountNumber).slice(-4),
    bank_code: String(bankCode),
    currency_code: normalizedCurrency
  };
};

const createRecipient = async ({ accountNumber, bankCode, accountName, currency = 'NGN', supplierName }) => {
  const normalizedCurrency = String(currency).toUpperCase();
  if (normalizedCurrency !== 'NGN') throw fail(422, 'Supplier bank recipients currently support NGN only.');
  return request('/transferrecipient', {
    method: 'POST',
    body: JSON.stringify({
      type: 'nuban',
      name: String(accountName).trim(),
      account_number: String(accountNumber),
      bank_code: String(bankCode),
      currency: normalizedCurrency,
      description: `OfficialBamClothings supplier: ${String(supplierName).slice(0, 100)}`
    })
  });
};

const initiateTransfer = async ({ amountMinor, recipientCode, reference, reason, currency = 'NGN' }) => {
  if (!Number.isSafeInteger(Number(amountMinor)) || Number(amountMinor) <= 0) {
    throw fail(400, 'Supplier transfer amount is invalid.');
  }
  if (!/^[a-z0-9_-]{16,50}$/.test(String(reference))) {
    throw fail(400, 'Supplier transfer reference is invalid.');
  }
  return request('/transfer', {
    method: 'POST',
    body: JSON.stringify({
      source: 'balance',
      amount: Number(amountMinor),
      recipient: String(recipientCode),
      reference: String(reference),
      reason: String(reason).slice(0, 100),
      currency: String(currency).toUpperCase()
    })
  });
};

const finalizeTransfer = async ({ transferCode, otp }) => {
  if (!/^TRF_[A-Za-z0-9]+$/.test(String(transferCode)) || !/^\\d{4,10}$/.test(String(otp))) {
    throw fail(400, 'A valid transfer code and OTP are required.');
  }
  return request('/transfer/finalize_transfer', {
    method: 'POST',
    body: JSON.stringify({ transfer_code: transferCode, otp: String(otp) })
  });
};

const verifyTransfer = async ({ reference }) => {
  if (!/^[a-z0-9_-]{16,50}$/.test(String(reference))) {
    throw fail(400, 'Supplier transfer reference is invalid.');
  }
  return request(`/transfer/verify/${encodeURIComponent(reference)}`, { method: 'GET' });
};

module.exports = {
  listBanks,
  resolveBankAccount,
  createRecipient,
  initiateTransfer,
  finalizeTransfer,
  verifyTransfer
};
