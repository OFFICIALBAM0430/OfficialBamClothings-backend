'use strict';

const { Coupon, CouponRedemption, Cart, CartItem, ProductVariant } = require('../models');
const { Op } = require('sequelize');
const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });

const calculateCoupon = async ({ userId, code, subtotalMinor, currencyCode, transaction = null, lock = false }) => {
  const normalizedCode = String(code || '').trim().toUpperCase();
  if (!normalizedCode) throw fail(400, 'Enter a coupon code.');
  const coupon = await Coupon.findOne({
    where: { code: normalizedCode },
    ...(transaction ? { transaction } : {}),
    ...(lock && transaction ? { lock: transaction.LOCK.UPDATE } : {})
  });
  const now = new Date();
  if (!coupon || !coupon.is_active ||
      (coupon.starts_at && new Date(coupon.starts_at) > now) ||
      (coupon.expires_at && new Date(coupon.expires_at) <= now)) {
    throw fail(400, 'This coupon is invalid or no longer active.');
  }
  if (coupon.usage_limit !== null && coupon.usage_count >= coupon.usage_limit) {
    throw fail(409, 'This coupon has reached its redemption limit.');
  }
  if (Number(subtotalMinor) < Number(coupon.min_subtotal_minor)) {
    throw fail(400, 'Your cart does not meet the minimum spend for this coupon.');
  }
  if (coupon.discount_type === 'FIXED' && coupon.currency_code !== currencyCode) {
    throw fail(400, `This coupon is only valid for ${coupon.currency_code} orders.`);
  }
  const priorUses = await CouponRedemption.count({
    where: { coupon_id: coupon.id, user_id: userId },
    ...(transaction ? { transaction } : {})
  });
  if (priorUses >= coupon.per_user_limit) throw fail(409, 'You have already used this coupon the maximum number of times.');
  let discountMinor = coupon.discount_type === 'PERCENTAGE'
    ? Math.floor(Number(subtotalMinor) * Number(coupon.discount_value) / 100)
    : Number(coupon.discount_value);
  if (coupon.max_discount_minor !== null) discountMinor = Math.min(discountMinor, Number(coupon.max_discount_minor));
  discountMinor = Math.min(discountMinor, Number(subtotalMinor));
  if (!Number.isSafeInteger(discountMinor) || discountMinor <= 0) throw fail(400, 'This coupon does not apply a valid discount to your cart.');
  return { coupon, discountMinor, couponCode: coupon.code };
};

const validateForCart = async (userId, code) => {
  const cart = await Cart.findOne({
    where: { user_id: userId, status: 'ACTIVE' },
    include: [{ model: CartItem, as: 'items', include: [{ model: ProductVariant, as: 'variant' }] }]
  });
  if (!cart || !cart.items.length) throw fail(400, 'Your cart is empty.');
  const currencies = [...new Set(cart.items.map(item => item.variant?.currency_code).filter(Boolean))];
  if (currencies.length !== 1) throw fail(409, 'Your cart must contain products in one currency.');
  const subtotalMinor = cart.items.reduce((sum,item)=>sum+Number(item.variant.price_minor)*Number(item.quantity),0);
  if (!Number.isSafeInteger(subtotalMinor)) throw fail(409, 'Cart subtotal exceeds the supported amount.');
  const result = await calculateCoupon({ userId, code, subtotalMinor, currencyCode: currencies[0] });
  return {
    code: result.couponCode,
    discount_type: result.coupon.discount_type,
    discount_value: result.coupon.discount_value,
    discount_minor: result.discountMinor,
    currency_code: currencies[0],
    subtotal_minor: subtotalMinor,
    total_after_discount_minor: subtotalMinor - result.discountMinor
  };
};

const listCoupons = async () => Coupon.findAll({ order: [['created_at', 'DESC']] });
const createCoupon = async (payload) => Coupon.create({ ...payload, code: payload.code.trim().toUpperCase() });
const updateCoupon = async (id, payload) => {
  const coupon = await Coupon.findByPk(id);
  if (!coupon) throw fail(404, 'Coupon not found.');
  if (payload.code) payload.code = payload.code.trim().toUpperCase();
  await coupon.update(payload);
  return coupon;
};

module.exports = { calculateCoupon, validateForCart, listCoupons, createCoupon, updateCoupon };
