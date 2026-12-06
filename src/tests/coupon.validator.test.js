'use strict';

const { createCouponSchema, updateCouponSchema } = require('../validators/coupon.validator');

describe('coupon request validation', () => {
  const valid = { code: 'welcome10', discount_type: 'PERCENTAGE', discount_value: 10 };
  test('normalizes coupon codes and applies safe defaults', () => {
    const { error, value } = createCouponSchema.validate(valid);
    expect(error).toBeUndefined();
    expect(value.code).toBe('WELCOME10');
    expect(value.per_user_limit).toBe(1);
    expect(value.is_active).toBe(true);
  });
  test('rejects percentages above 100 and fixed coupons without currency', () => {
    expect(createCouponSchema.validate({ ...valid, discount_value: 101 }).error).toBeDefined();
    expect(createCouponSchema.validate({ code:'FIXED500',discount_type:'FIXED',discount_value:500 }).error).toBeDefined();
  });
  test('accepts fixed coupon with currency and expiry without a start date', () => {
    expect(createCouponSchema.validate({ code:'SHIP500',discount_type:'FIXED',discount_value:500,currency_code:'NGN',expires_at:'2027-01-01T00:00:00.000Z' }).error).toBeUndefined();
  });
  test('rejects expiry earlier than its start date and empty updates', () => {
    expect(createCouponSchema.validate({ ...valid, starts_at:'2027-02-01T00:00:00.000Z',expires_at:'2027-01-01T00:00:00.000Z' }).error).toBeDefined();
    expect(updateCouponSchema.validate({}).error).toBeDefined();
  });
});
