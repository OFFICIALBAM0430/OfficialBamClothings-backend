'use strict';

jest.mock('../models', () => ({
  Coupon: { findOne: jest.fn() },
  CouponRedemption: { count: jest.fn() },
  Cart: { findOne: jest.fn() },
  CartItem: {},
  ProductVariant: {}
}));

const { Coupon, CouponRedemption } = require('../models');
const { calculateCoupon } = require('../services/coupon.service');

const makeCoupon = (overrides = {}) => ({
  id: 7,
  code: 'WELCOME10',
  discount_type: 'PERCENTAGE',
  discount_value: 10,
  currency_code: null,
  min_subtotal_minor: 0,
  max_discount_minor: null,
  starts_at: null,
  expires_at: null,
  usage_limit: null,
  usage_count: 0,
  per_user_limit: 1,
  is_active: true,
  ...overrides
});

describe('coupon service', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    Coupon.findOne.mockResolvedValue(makeCoupon());
    CouponRedemption.count.mockResolvedValue(0);
  });

  test('calculates percentage discount in integer minor units', async () => {
    const result = await calculateCoupon({ userId: 3, code: ' welcome10 ', subtotalMinor: 12500, currencyCode: 'NGN' });
    expect(result.discountMinor).toBe(1250);
    expect(result.couponCode).toBe('WELCOME10');
  });

  test('caps percentage discount at configured maximum', async () => {
    Coupon.findOne.mockResolvedValue(makeCoupon({ discount_value: 50, max_discount_minor: 2000 }));
    const result = await calculateCoupon({ userId: 3, code: 'WELCOME10', subtotalMinor: 10000, currencyCode: 'NGN' });
    expect(result.discountMinor).toBe(2000);
  });

  test('caps a fixed discount at the cart subtotal', async () => {
    Coupon.findOne.mockResolvedValue(makeCoupon({ discount_type: 'FIXED', discount_value: 50000, currency_code: 'NGN' }));
    const result = await calculateCoupon({ userId: 3, code: 'WELCOME10', subtotalMinor: 10000, currencyCode: 'NGN' });
    expect(result.discountMinor).toBe(10000);
  });

  test('rejects fixed coupons used in another currency', async () => {
    Coupon.findOne.mockResolvedValue(makeCoupon({ discount_type: 'FIXED', discount_value: 500, currency_code: 'USD' }));
    await expect(calculateCoupon({ userId: 3, code: 'WELCOME10', subtotalMinor: 10000, currencyCode: 'NGN' }))
      .rejects.toMatchObject({ statusCode: 400 });
  });

  test('rejects inactive, expired and exhausted coupons', async () => {
    Coupon.findOne.mockResolvedValue(makeCoupon({ is_active: false }));
    await expect(calculateCoupon({ userId: 3, code: 'WELCOME10', subtotalMinor: 10000, currencyCode: 'NGN' }))
      .rejects.toMatchObject({ statusCode: 400 });
    Coupon.findOne.mockResolvedValue(makeCoupon({ expires_at: new Date(Date.now() - 1000) }));
    await expect(calculateCoupon({ userId: 3, code: 'WELCOME10', subtotalMinor: 10000, currencyCode: 'NGN' }))
      .rejects.toMatchObject({ statusCode: 400 });
    Coupon.findOne.mockResolvedValue(makeCoupon({ usage_limit: 2, usage_count: 2 }));
    await expect(calculateCoupon({ userId: 3, code: 'WELCOME10', subtotalMinor: 10000, currencyCode: 'NGN' }))
      .rejects.toMatchObject({ statusCode: 409 });
  });

  test('enforces minimum spend and per-customer redemption limits', async () => {
    Coupon.findOne.mockResolvedValue(makeCoupon({ min_subtotal_minor: 5000 }));
    await expect(calculateCoupon({ userId: 3, code: 'WELCOME10', subtotalMinor: 4000, currencyCode: 'NGN' }))
      .rejects.toMatchObject({ statusCode: 400 });
    Coupon.findOne.mockResolvedValue(makeCoupon());
    CouponRedemption.count.mockResolvedValue(1);
    await expect(calculateCoupon({ userId: 3, code: 'WELCOME10', subtotalMinor: 10000, currencyCode: 'NGN' }))
      .rejects.toMatchObject({ statusCode: 409 });
  });
});
