'use strict';

jest.mock('../config/database', () => ({
  sequelize: {
    transaction: jest.fn(async (_options, callback) => callback({
      LOCK: { UPDATE: 'UPDATE' }
    }))
  }
}));
jest.mock('../models', () => ({
  User: { findByPk: jest.fn() },
  Address: {
    findAll: jest.fn(),
    findOne: jest.fn(),
    findByPk: jest.fn(),
    count: jest.fn(),
    create: jest.fn(),
    update: jest.fn()
  },
  ShippingQuote: { update: jest.fn(), count: jest.fn() }
}));

const { User, Address, ShippingQuote } = require('../models');
const service = require('../services/address.service');

describe('customer address service', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    User.findByPk.mockResolvedValue({ id: 9 });
    Address.count.mockResolvedValue(0);
    Address.update.mockResolvedValue([1]);
    ShippingQuote.update.mockResolvedValue([0]);
  });

  test('automatically makes the first saved address the default', async () => {
    const saved = { id: 4, user_id: 9, is_default: true };
    Address.create.mockResolvedValue(saved);

    const result = await service.createAddress(9, {
      recipient_name: 'Test Customer',
      phone: '+2348012345678',
      country_code: 'NG',
      country: 'Nigeria',
      state: 'Lagos',
      city: 'Ikeja',
      address_line_1: '10 Test Street'
    });

    expect(Address.create).toHaveBeenCalledWith(
      expect.objectContaining({ user_id: 9, is_default: true }),
      expect.objectContaining({ transaction: expect.any(Object) })
    );
    expect(result).toBe(saved);
  });

  test('only clears existing default addresses for the authenticated owner', async () => {
    Address.count.mockResolvedValue(1);
    Address.create.mockResolvedValue({ id: 5, is_default: true });

    await service.createAddress(9, {
      recipient_name: 'Test Customer',
      phone: '+2348012345678',
      country_code: 'NG',
      country: 'Nigeria',
      state: 'Lagos',
      city: 'Ikeja',
      address_line_1: '10 Test Street',
      is_default: true
    });

    expect(Address.update).toHaveBeenCalledWith(
      { is_default: false },
      expect.objectContaining({
        where: { user_id: 9, is_default: true },
        transaction: expect.any(Object)
      })
    );
  });

  test('rejects editing another customer address', async () => {
    Address.findOne.mockResolvedValue(null);

    await expect(service.updateAddress(9, 77, { city: 'Abuja' }))
      .rejects.toMatchObject({ statusCode: 404, message: 'Address not found.' });
  });

  test('invalidates active shipping quotes when the destination address changes', async () => {
    const address = {
      id: 12,
      user_id: 9,
      is_default: false,
      update: jest.fn().mockResolvedValue(undefined)
    };
    Address.findOne.mockResolvedValue(address);

    await service.updateAddress(9, 12, { city: 'Abuja' });

    expect(ShippingQuote.update).toHaveBeenCalledWith(
      { status: 'SUPERSEDED' },
      expect.objectContaining({
        where: { shipping_address_id: 12, status: 'ACTIVE' },
        transaction: expect.any(Object)
      })
    );
  });

  test('returns a controlled conflict instead of a foreign-key server error for addresses used by quote history', async () => {
    Address.findOne.mockResolvedValue({ id: 15, user_id: 9, is_default: true });
    ShippingQuote.count.mockResolvedValue(1);

    await expect(service.deleteAddress(9, 15)).rejects.toMatchObject({
      statusCode: 409
    });
  });
});
