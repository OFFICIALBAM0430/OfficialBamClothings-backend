'use strict';

jest.mock('../config/database', () => ({
  sequelize: { transaction: jest.fn() }
}));

jest.mock('../models', () => ({
  Supplier: { findByPk: jest.fn() },
  SupplierPayoutDestination: {
    findOne: jest.fn(),
    findByPk: jest.fn(),
    findAndCountAll: jest.fn(),
    create: jest.fn()
  }
}));

jest.mock('../services/financial-audit-outbox.service', () => ({ enqueueFinancialAudit: jest.fn().mockResolvedValue({ id: 'audit-event' }) }));

jest.mock('../services/paystack-transfer.service', () => ({
  listBanks: jest.fn(),
  resolveBankAccount: jest.fn(),
  createRecipient: jest.fn()
}));

const { sequelize } = require('../config/database');
const { Supplier, SupplierPayoutDestination } = require('../models');
const paystack = require('../services/paystack-transfer.service');
const { enqueueFinancialAudit } = require('../services/financial-audit-outbox.service');
const service = require('../services/supplier-payout-destination.service');

const transaction = { LOCK: { UPDATE: 'UPDATE' } };
const supplier = { id: 8, name: 'Example Supplier Ltd', status: 'ACTIVE' };

beforeEach(() => {
  jest.clearAllMocks();
  sequelize.transaction.mockImplementation(async (...args) => {
    const callback = typeof args[0] === 'function' ? args[0] : args[1];
    return callback(transaction);
  });
  Supplier.findByPk.mockResolvedValue(supplier);
  SupplierPayoutDestination.findOne.mockResolvedValue(null);
  paystack.resolveBankAccount.mockResolvedValue({
    account_name: 'EXAMPLE SUPPLIER LIMITED',
    account_number_last4: '4321',
    bank_code: '057',
    currency_code: 'NGN'
  });
  paystack.createRecipient.mockResolvedValue({
    recipient_code: 'RCP_example123',
    name: 'EXAMPLE SUPPLIER LIMITED',
    active: true,
    details: { bank_name: 'Zenith Bank' }
  });
});

describe('supplier payout bank destination workflow', () => {
  test('returns Paystack bank list without exposing provider credentials', async () => {
    paystack.listBanks.mockResolvedValue([{ name: 'Zenith Bank', code: '057' }]);
    const result = await service.getBanks({ currency: 'NGN' });
    expect(result).toEqual([{ name: 'Zenith Bank', code: '057' }]);
    expect(paystack.listBanks).toHaveBeenCalledWith({ currency: 'NGN' });
  });

  test('resolves an account and returns only masked account details', async () => {
    const result = await service.resolveSupplierBankAccount({
      supplierId: 8,
      accountNumber: '0123454321',
      bankCode: '057'
    });
    expect(result).toEqual({
      supplier_id: 8,
      account_name: 'EXAMPLE SUPPLIER LIMITED',
      account_number_last4: '4321',
      bank_code: '057',
      currency_code: 'NGN',
      confirmation_required: true
    });
    expect(JSON.stringify(result)).not.toContain('0123454321');
  });

  test('requires the administrator to confirm the exact resolved account name', async () => {
    await expect(service.registerSupplierBankDestination({
      supplierId: 8,
      accountNumber: '0123454321',
      bankCode: '057',
      confirmedAccountName: 'Wrong Name',
      adminUserId: 3
    })).rejects.toMatchObject({ statusCode: 409 });

    expect(paystack.createRecipient).not.toHaveBeenCalled();
    expect(SupplierPayoutDestination.create).not.toHaveBeenCalled();
  });

  test('creates a Paystack recipient but stores only masked account data', async () => {
    SupplierPayoutDestination.create.mockImplementation(async (values) => ({ id: 21, ...values }));

    const destination = await service.registerSupplierBankDestination({
      supplierId: 8,
      accountNumber: '0123454321',
      bankCode: '057',
      confirmedAccountName: 'Example Supplier Limited',
      adminUserId: 3
    });

    expect(paystack.createRecipient).toHaveBeenCalledWith({
      accountNumber: '0123454321',
      bankCode: '057',
      accountName: 'EXAMPLE SUPPLIER LIMITED',
      currency: 'NGN',
      supplierName: 'Example Supplier Ltd'
    });
    const savedValues = SupplierPayoutDestination.create.mock.calls[0][0];
    expect(savedValues).toMatchObject({
      supplier_id: 8,
      recipient_code: 'RCP_example123',
      account_number_last4: '4321',
      account_name: 'EXAMPLE SUPPLIER LIMITED',
      bank_name: 'Zenith Bank',
      status: 'PENDING_VERIFICATION',
      created_by: 3
    });
    expect(savedValues).not.toHaveProperty('account_number');
    expect(enqueueFinancialAudit).toHaveBeenCalledWith(expect.objectContaining({
      transaction, adminUserId: 3, action: 'SUPPLIER_BANK_DESTINATION_REGISTERED',
      entityType: 'SUPPLIER_PAYOUT_DESTINATION', entityId: 21
    }));
    expect(JSON.stringify(destination)).not.toContain('0123454321');
  });

  test('blocks a second pending or active destination for the supplier', async () => {
    SupplierPayoutDestination.findOne.mockResolvedValue({ id: 10, status: 'ACTIVE' });

    await expect(service.registerSupplierBankDestination({
      supplierId: 8,
      accountNumber: '0123454321',
      bankCode: '057',
      confirmedAccountName: 'Example Supplier Limited',
      adminUserId: 3
    })).rejects.toMatchObject({ statusCode: 409 });

    expect(paystack.resolveBankAccount).not.toHaveBeenCalled();
    expect(paystack.createRecipient).not.toHaveBeenCalled();
  });

  test('requires a different administrator to verify the destination', async () => {
    SupplierPayoutDestination.findByPk.mockResolvedValue({
      id: 21,
      status: 'PENDING_VERIFICATION',
      created_by: 3,
      update: jest.fn()
    });

    await expect(service.verifySupplierBankDestination({
      destinationId: 21,
      adminUserId: 3
    })).rejects.toMatchObject({ statusCode: 403 });
  });

  test('activates a pending destination after independent administrator verification', async () => {
    const destination = {
      id: 21,
      status: 'PENDING_VERIFICATION',
      created_by: 3,
      update: jest.fn(async (values) => Object.assign(destination, values))
    };
    SupplierPayoutDestination.findByPk.mockResolvedValue(destination);

    const verified = await service.verifySupplierBankDestination({
      destinationId: 21,
      adminUserId: 4
    });

    expect(verified.status).toBe('ACTIVE');
    expect(verified.verified_by).toBe(4);
    expect(verified.verified_at).toBeTruthy();
    expect(enqueueFinancialAudit).toHaveBeenCalledWith(expect.objectContaining({
      transaction, adminUserId: 4, action: 'SUPPLIER_BANK_DESTINATION_VERIFIED'
    }));
  });

  test('revokes a pending or active destination with an audit reason', async () => {
    const destination = {
      id: 21,
      status: 'ACTIVE',
      update: jest.fn(async (values) => Object.assign(destination, values))
    };
    SupplierPayoutDestination.findByPk.mockResolvedValue(destination);

    const revoked = await service.revokeSupplierBankDestination({
      destinationId: 21,
      adminUserId: 4,
      reason: 'Supplier changed banks'
    });

    expect(revoked.status).toBe('REVOKED');
    expect(revoked.revoked_by).toBe(4);
    expect(revoked.revocation_reason).toBe('Supplier changed banks');
    expect(enqueueFinancialAudit).toHaveBeenCalledWith(expect.objectContaining({
      transaction, adminUserId: 4, action: 'SUPPLIER_BANK_DESTINATION_REVOKED'
    }));
  });
});
