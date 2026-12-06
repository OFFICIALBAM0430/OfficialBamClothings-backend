'use strict';

const {
  createAddressSchema,
  updateAddressSchema,
  addressIdSchema
} = require('../validators/address.validator');

const validAddress = {
  recipient_name: 'Test Customer',
  phone: '+2348012345678',
  country_code: 'NG',
  country: 'Nigeria',
  state: 'Lagos',
  city: 'Ikeja',
  address_line_1: '10 Test Street'
};

describe('customer address validation', () => {
  test('accepts a valid Nigerian shipping address and normalizes country code', () => {
    const { error, value } = createAddressSchema.validate({ ...validAddress, country_code: 'ng' });
    expect(error).toBeUndefined();
    expect(value.country_code).toBe('NG');
    expect(value.address_type).toBe('SHIPPING');
  });

  test('rejects incomplete addresses', () => {
    const { error } = createAddressSchema.validate({ recipient_name: 'Test Customer' });
    expect(error).toBeDefined();
  });

  test('rejects invalid address types and oversized instructions', () => {
    expect(createAddressSchema.validate({ ...validAddress, address_type: 'HOME' }).error).toBeDefined();
    expect(updateAddressSchema.validate({ delivery_instructions: 'x'.repeat(1001) }).error).toBeDefined();
  });

  test('requires at least one field for updates and a positive address ID', () => {
    expect(updateAddressSchema.validate({}).error).toBeDefined();
    expect(addressIdSchema.validate({ addressId: '0' }).error).toBeDefined();
    expect(addressIdSchema.validate({ addressId: '12' }).error).toBeUndefined();
  });
});
