'use strict';

const crypto = require('crypto');
const { sequelize } = require('../config/database');
const { Cart, CartItem, Product, ProductVariant, Address, ShippingZone, ShippingRate, ShippingQuote } = require('../models');

const httpError = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const toSafeMinor = (value, label) => {
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number < 0) throw httpError(409, `Invalid ${label}; contact support.`);
  return number;
};

const createZone = async (payload) => {
  const normalized = [...new Set(payload.country_codes.map((code) => code.toUpperCase()))];
  const existing = await ShippingZone.findAll({ where: { is_active: true } });
  const overlap = existing.find((zone) => zone.country_codes.some((code) => normalized.includes(code)));
  if (overlap) throw httpError(409, `One or more countries already belong to active shipping zone "${overlap.name}".`);
  return ShippingZone.create({ ...payload, country_codes: normalized });
};

const listZones = async () => ShippingZone.findAll({
  include: [{ model: ShippingRate, as: 'rates' }],
  order: [['name', 'ASC'], [{ model: ShippingRate, as: 'rates' }, 'currency_code', 'ASC']]
});

const createRate = async (zoneId, payload) => {
  const zone = await ShippingZone.findByPk(zoneId);
  if (!zone) throw httpError(404, 'Shipping zone not found.');
  if (!zone.is_active) throw httpError(409, 'Cannot add a rate to an inactive shipping zone.');
  return ShippingRate.create({ ...payload, zone_id: zone.id });
};

const quoteCart = async (userId, { shipping_address_id }) => sequelize.transaction(async (transaction) => {
  const cart = await Cart.findOne({
    where: { user_id: userId, status: 'ACTIVE' },
    include: [{ model: CartItem, as: 'items', include: [{ model: ProductVariant, as: 'variant', include: [{ model: Product, as: 'product' }] }] }],
    transaction,
    // Lock only the carts row. Locking every joined row fails in PostgreSQL
    // because the nested associations are LEFT OUTER JOINs.
    lock: { level: transaction.LOCK.UPDATE, of: Cart }
  });
  if (!cart || !cart.items.length) throw httpError(400, 'Your cart is empty.');
  const address = await Address.findOne({ where: { id: shipping_address_id, user_id: userId }, transaction });
  if (!address) throw httpError(404, 'Shipping address not found.');
  const currencies = [...new Set(cart.items.map((item) => item.variant.currency_code))];
  if (currencies.length !== 1) throw httpError(409, 'Your cart must contain items in one currency.');
  if (cart.items.some((item) => item.variant.status !== 'ACTIVE' || !item.variant.product || item.variant.product.status !== 'ACTIVE')) {
    throw httpError(409, 'Your cart contains an unavailable product or variant.');
  }
  const currency = currencies[0];
  const subtotal = cart.items.reduce((sum, item) => {
    const line = toSafeMinor(Number(item.variant.price_minor) * item.quantity, 'line total');
    return toSafeMinor(sum + line, 'cart subtotal');
  }, 0);
  const zones = await ShippingZone.findAll({ where: { is_active: true }, include: [{ model: ShippingRate, as: 'rates', where: { is_active: true, currency_code: currency }, required: true }], transaction });
  const zone = zones.find((candidate) => candidate.country_codes.includes(address.country_code.toUpperCase()));
  if (!zone) throw httpError(422, 'We do not currently have an automatic shipping rate for this destination. Please contact customer support for a shipping quote.');
  const rates = zone.rates.filter((rate) => rate.currency_code === currency);
  if (!rates.length) throw httpError(422, `No ${currency} shipping service is configured for this destination.`);
  await ShippingQuote.update({ status: 'SUPERSEDED' }, { where: { user_id: userId, cart_id: cart.id, status: 'ACTIVE' }, transaction });
  const quotes = [];
  for (const rate of rates) {
    const flat = toSafeMinor(rate.flat_rate_minor, 'shipping rate');
    const threshold = rate.free_shipping_threshold_minor === null ? null : toSafeMinor(rate.free_shipping_threshold_minor, 'free shipping threshold');
    const shipping = threshold !== null && subtotal >= threshold ? 0 : flat;
    const quote = await ShippingQuote.create({
      id: crypto.randomUUID(),
      user_id: userId,
      cart_id: cart.id,
      shipping_rate_id: rate.id,
      shipping_address_id: address.id,
      currency_code: currency,
      subtotal_minor: subtotal,
      shipping_minor: shipping,
      expires_at: new Date(Date.now() + 20 * 60 * 1000),
      status: 'ACTIVE'
    }, { transaction });
    quotes.push({
      quote_id: quote.id,
      rate_id: rate.id,
      service: rate.name,
      service_code: rate.service_code,
      currency_code: currency,
      shipping_minor: shipping,
      min_delivery_days: rate.min_delivery_days,
      max_delivery_days: rate.max_delivery_days,
      expires_at: quote.expires_at
    });
  }
  return { cart_id: cart.id, destination: { country_code: address.country_code, country: address.country }, subtotal_minor: subtotal, currency_code: currency, quotes };
});

const getActiveQuote = async ({ userId, cartId, quoteId, transaction }) => {
  const quote = await ShippingQuote.findOne({
    where: { id: quoteId, user_id: userId, cart_id: cartId, status: 'ACTIVE' },
    include: [{ model: ShippingRate, as: 'rate' }],
    transaction,
    lock: transaction ? { level: transaction.LOCK.UPDATE, of: ShippingQuote } : undefined
  });
  if (!quote || new Date(quote.expires_at).getTime() <= Date.now()) throw httpError(409, 'Shipping quote is missing or expired. Request a new quote.');
  return quote;
};

module.exports = { createZone, listZones, createRate, quoteCart, getActiveQuote };