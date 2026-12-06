'use strict';

const { sequelize } = require('../config/database');
const { Cart, CartItem, Product, ProductVariant, ProductImage, Address } = require('../models');
const { getActiveQuote } = require('./shipping.service');

const httpError = (statusCode, message) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
};

const safeInteger = (value, field) => {
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 0) throw httpError(409, `Invalid ${field} value. Contact support.`);
  return parsed;
};

const getOrCreateCart = async (userId, transaction) => {
  const [cart] = await Cart.findOrCreate({
    where: { user_id: userId, status: 'ACTIVE' },
    defaults: { user_id: userId, status: 'ACTIVE' },
    transaction
  });
  return cart;
};

const getCart = async (userId) => {
  return sequelize.transaction(async (transaction) => {
    const cart = await getOrCreateCart(userId, transaction);
    const fullCart = await Cart.findByPk(cart.id, {
      transaction,
      include: [{
        model: CartItem,
        as: 'items',
        include: [{
          model: ProductVariant,
          as: 'variant',
          include: [
            { model: Product, as: 'product', attributes: ['id', 'name', 'slug', 'status'] },
            { model: ProductImage, as: 'images', attributes: ['image_url', 'alt_text', 'is_primary'], required: false }
          ]
        }]
      }]
    });
    const items = fullCart.items.map((item) => {
      const variant = item.variant;
      const unitPrice = safeInteger(variant.price_minor, 'variant price');
      return {
        id: item.id,
        variant_id: variant.id,
        product: variant.product,
        sku: variant.sku,
        variant_status: variant.status,
        size: variant.size,
        color: variant.color,
        quantity: item.quantity,
        unit_price_minor: unitPrice,
        currency_code: variant.currency_code,
        line_total_minor: safeInteger(unitPrice * item.quantity, 'line total'),
        images: variant.images
      };
    });
    const currencies = [...new Set(items.map((item) => item.currency_code))];
    return {
      id: fullCart.id,
      currency_code: currencies.length === 1 ? currencies[0] : null,
      items,
      subtotal_minor: items.reduce((sum, item) => safeInteger(sum + item.line_total_minor, 'cart subtotal'), 0),
      item_count: items.reduce((sum, item) => sum + item.quantity, 0)
    };
  });
};

const addItem = async (userId, { variant_id, quantity }) => {
  await sequelize.transaction(async (transaction) => {
    const variant = await ProductVariant.findOne({
      where: { id: variant_id, status: 'ACTIVE' },
      include: [{ model: Product, as: 'product', where: { status: 'ACTIVE' }, required: true }],
      transaction,
      lock: transaction.LOCK.UPDATE
    });
    if (!variant) throw httpError(404, 'Active product variant not found.');
    const cartRecord = await getOrCreateCart(userId, transaction);
    // Lock the cart and its item rows separately. Locking CartItem with a
    // LEFT JOIN to ProductVariant makes PostgreSQL reject FOR UPDATE.
    const cart = await Cart.findByPk(cartRecord.id, { transaction, lock: transaction.LOCK.UPDATE });
    const existingItems = await CartItem.findAll({
      where: { cart_id: cart.id },
      attributes: ['id', 'variant_id', 'quantity'],
      transaction,
      lock: transaction.LOCK.UPDATE
    });
    const existingVariants = existingItems.length
      ? await ProductVariant.findAll({
          where: { id: existingItems.map((item) => item.variant_id) },
          attributes: ['id', 'currency_code'],
          transaction
        })
      : [];
    const existingCurrencies = [...new Set(existingVariants.map((item) => item.currency_code))];
    if (existingCurrencies.length && !existingCurrencies.includes(variant.currency_code)) {
      throw httpError(409, 'A cart can contain items in one currency only. Remove items in another currency first.');
    }
    const [item, created] = await CartItem.findOrCreate({
      where: { cart_id: cart.id, variant_id },
      defaults: { cart_id: cart.id, variant_id, quantity },
      transaction
    });
    if (!created) {
      const nextQuantity = item.quantity + quantity;
      if (nextQuantity > 50) throw httpError(400, 'Maximum quantity per cart item is 50.');
      await item.update({ quantity: nextQuantity }, { transaction });
    }
    await cart.update({ currency_code: variant.currency_code }, { transaction });
  });
  return getCart(userId);
};

const updateItem = async (userId, itemId, quantity) => {
  return sequelize.transaction(async (transaction) => {
    const cart = await Cart.findOne({ where: { user_id: userId, status: 'ACTIVE' }, transaction });
    if (!cart) throw httpError(404, 'Cart not found.');
    const item = await CartItem.findOne({ where: { id: itemId, cart_id: cart.id }, transaction, lock: transaction.LOCK.UPDATE });
    if (!item) throw httpError(404, 'Cart item not found.');
    await item.update({ quantity }, { transaction });
    return true;
  }).then(() => getCart(userId));
};

const removeItem = async (userId, itemId) => {
  return sequelize.transaction(async (transaction) => {
    const cart = await Cart.findOne({ where: { user_id: userId, status: 'ACTIVE' }, transaction });
    if (!cart) throw httpError(404, 'Cart not found.');
    const item = await CartItem.findOne({ where: { id: itemId, cart_id: cart.id }, transaction, lock: transaction.LOCK.UPDATE });
    if (!item) throw httpError(404, 'Cart item not found.');
    await item.destroy({ transaction });
    const remaining = await CartItem.count({ where: { cart_id: cart.id }, transaction });
    if (!remaining) await cart.update({ currency_code: null }, { transaction });
    return true;
  }).then(() => getCart(userId));
};

const clearCart = async (userId) => {
  return sequelize.transaction(async (transaction) => {
    const cart = await Cart.findOne({ where: { user_id: userId, status: 'ACTIVE' }, transaction, lock: transaction.LOCK.UPDATE });
    if (!cart) return;
    await CartItem.destroy({ where: { cart_id: cart.id }, transaction });
    await cart.update({ currency_code: null }, { transaction });
  });
};

const previewCheckout = async (userId, { shipping_quote_id, billing_address_id = null }) => {
  const cart = await getCart(userId);
  if (!cart.items.length) throw httpError(400, 'Your cart is empty.');
  if (cart.items.some((item) => !item.product || item.product.status !== 'ACTIVE' || item.variant_status !== 'ACTIVE')) {
    throw httpError(409, 'Your cart contains a product that is no longer available. Remove it before checkout.');
  }
  if (cart.items.some((item) => !item.variant_id)) throw httpError(409, 'Your cart contains an invalid product variant.');
  if (!cart.currency_code) throw httpError(409, 'Your cart contains more than one currency.');
  const quote = await getActiveQuote({ userId, cartId: cart.id, quoteId: shipping_quote_id });
  if (quote.currency_code !== cart.currency_code || Number(quote.subtotal_minor) !== cart.subtotal_minor) {
    throw httpError(409, 'Your cart changed after the shipping quote was created. Request a new shipping quote.');
  }
  const shippingAddress = await Address.findOne({ where: { id: quote.shipping_address_id, user_id: userId } });
  if (!shippingAddress) throw httpError(409, 'The shipping address for this quote is no longer available.');
  let billingAddress = null;
  if (billing_address_id) {
    billingAddress = await Address.findOne({ where: { id: billing_address_id, user_id: userId } });
    if (!billingAddress) throw httpError(404, 'Billing address not found.');
  }
  const shippingMinor = safeInteger(quote.shipping_minor, 'shipping amount');
  const totalMinor = safeInteger(cart.subtotal_minor + shippingMinor, 'checkout total');
  return {
    currency_code: cart.currency_code,
    items: cart.items,
    subtotal_minor: cart.subtotal_minor,
    shipping_minor: shippingMinor,
    discount_minor: 0,
    total_minor: totalMinor,
    shipping_quote_id: quote.id,
    shipping_service: quote.rate ? quote.rate.name : null,
    shipping_address: shippingAddress,
    billing_address: billingAddress,
    quote_expires_at: quote.expires_at,
    checkout_status: 'READY_FOR_ORDER_CREATION',
    message: 'The server has validated the cart and shipping quote. Order creation and payment initialization are the next checkout steps.'
  };
};

module.exports = { getCart, addItem, updateItem, removeItem, clearCart, previewCheckout };
