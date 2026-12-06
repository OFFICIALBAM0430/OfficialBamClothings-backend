'use strict';

const crypto = require('crypto');
const { Transaction } = require('sequelize');
const { sequelize } = require('../config/database');
const {
  Cart, CartItem, Product, ProductVariant, Address, Inventory, InventoryLocation,
  Supplier, SupplierProduct, StockReservation, Order, OrderItem, ShippingQuote
} = require('../models');
const { getActiveQuote } = require('./shipping.service');
const { enqueueNotification } = require('./notification-outbox.service');
const couponService = require('./coupon.service');
const { CouponRedemption } = require('../models');

const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const safeMinor = (value, label) => {
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number < 0) throw fail(409, `Invalid ${label}; contact support.`);
  return number;
};
const addressSnapshot = (address) => ({
  recipient_name: address.recipient_name,
  phone: address.phone,
  country_code: address.country_code,
  country: address.country,
  state: address.state,
  city: address.city,
  postal_code: address.postal_code,
  address_line_1: address.address_line_1,
  address_line_2: address.address_line_2,
  delivery_instructions: address.delivery_instructions
});

const createOrder = async ({ userId, shippingQuoteId, billingAddressId = null, couponCode = null, idempotencyKey }) => {
  if (typeof idempotencyKey !== 'string' || idempotencyKey.trim().length < 8 || idempotencyKey.trim().length > 100) {
    throw fail(400, 'A unique Idempotency-Key header between 8 and 100 characters is required.');
  }

  return sequelize.transaction({
    isolationLevel: Transaction.ISOLATION_LEVELS.SERIALIZABLE
  }, async (transaction) => {
    const existing = await Order.findOne({
      where: { user_id: userId, idempotency_key: idempotencyKey.trim() },
      include: [{ model: OrderItem, as: 'items' }],
      transaction,
      lock: { level: transaction.LOCK.UPDATE, of: Order }
    });
    if (existing) return { order: existing, alreadyCreated: true };

    const cart = await Cart.findOne({
      where: { user_id: userId, status: 'ACTIVE' },
      include: [{
        model: CartItem,
        as: 'items',
        include: [{
          model: ProductVariant,
          as: 'variant',
          include: [{ model: Product, as: 'product' }]
        }]
      }],
      transaction,
      lock: { level: transaction.LOCK.UPDATE, of: Cart }
    });
    if (!cart || !cart.items.length) throw fail(400, 'Your cart is empty.');

    const quote = await getActiveQuote({ userId, cartId: cart.id, quoteId: shippingQuoteId, transaction });
    const shippingAddress = await Address.findOne({
      where: { id: quote.shipping_address_id, user_id: userId },
      transaction,
      lock: transaction.LOCK.UPDATE
    });
    if (!shippingAddress) throw fail(409, 'The shipping address for this quote is no longer available.');
    const billingAddress = billingAddressId
      ? await Address.findOne({ where: { id: billingAddressId, user_id: userId }, transaction })
      : null;
    if (billingAddressId && !billingAddress) throw fail(404, 'Billing address not found.');

    const currencyCodes = [...new Set(cart.items.map((item) => item.variant.currency_code))];
    if (currencyCodes.length !== 1 || currencyCodes[0] !== quote.currency_code) {
      throw fail(409, 'Cart currency changed after the shipping quote was created. Request a new quote.');
    }

    const lineItems = [];
    let subtotal = 0;
    for (const cartItem of cart.items) {
      const variant = cartItem.variant;
      const product = variant && variant.product;
      if (!variant || variant.status !== 'ACTIVE' || !product || product.status !== 'ACTIVE') {
        throw fail(409, 'Your cart contains a product or variant that is no longer available.');
      }
      const unitPrice = safeMinor(variant.price_minor, 'product price');
      const lineTotal = safeMinor(unitPrice * cartItem.quantity, 'line total');
      subtotal = safeMinor(subtotal + lineTotal, 'order subtotal');
      lineItems.push({ cartItem, variant, product, unitPrice, lineTotal });
    }
    if (Number(quote.subtotal_minor) !== subtotal) {
      throw fail(409, 'Product prices or cart quantities changed after the shipping quote. Request a new quote.');
    }
    const shippingMinor = safeMinor(quote.shipping_minor, 'shipping amount');
    const couponResult = couponCode ? await couponService.calculateCoupon({ userId, code: couponCode, subtotalMinor: subtotal, currencyCode: quote.currency_code, transaction, lock: true }) : null;
    const discountMinor = couponResult ? safeMinor(couponResult.discountMinor, 'coupon discount') : 0;
    const totalMinor = safeMinor(subtotal + shippingMinor - discountMinor, 'order total');
    const configuredMinutes = Number.parseInt(process.env.ORDER_RESERVATION_MINUTES || '30', 10);
    const reservationMinutes = Number.isInteger(configuredMinutes) ? Math.min(60, Math.max(5, configuredMinutes)) : 30;
    const reservationExpiresAt = new Date(Date.now() + reservationMinutes * 60 * 1000);

    const order = await Order.create({
      order_number: `OBC-${Date.now()}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
      user_id: userId,
      shipping_address: addressSnapshot(shippingAddress),
      billing_address: billingAddress ? addressSnapshot(billingAddress) : null,
      currency_code: quote.currency_code,
      subtotal_minor: subtotal,
      shipping_minor: shippingMinor,
      discount_minor: discountMinor,
      coupon_code: couponResult ? couponResult.couponCode : null,
      total_minor: totalMinor,
      order_status: 'PENDING_PAYMENT',
      payment_status: 'UNPAID',
      fulfilment_status: 'UNFULFILLED',
      reservation_expires_at: reservationExpiresAt,
      idempotency_key: idempotencyKey.trim()
    }, { transaction });

    if (couponResult) {
      await CouponRedemption.create({
        coupon_id: couponResult.coupon.id,
        user_id: userId,
        order_id: order.id,
        discount_minor: discountMinor,
        currency_code: quote.currency_code
      }, { transaction });
      await couponResult.coupon.update({ usage_count: couponResult.coupon.usage_count + 1 }, { transaction });
    }

    for (const line of lineItems) {
      const inventoryRows = await Inventory.findAll({
        where: { variant_id: line.variant.id },
        transaction,
        lock: transaction.LOCK.UPDATE,
        order: [['id', 'ASC']]
      });
      const sources = [];
      for (const inventory of inventoryRows) {
        const location = await InventoryLocation.findByPk(inventory.location_id, { transaction });
        if (!location || !location.is_active) continue;
        if (inventory.supplier_id === null) {
          if (location.supplier_id === null) sources.push({ inventory, supplierId: null, fulfilmentSource: 'OWN_INVENTORY' });
          continue;
        }
        if (String(location.supplier_id) !== String(inventory.supplier_id)) continue;
        const supplier = await Supplier.findByPk(inventory.supplier_id, { transaction });
        if (!supplier || supplier.status !== 'ACTIVE') continue;
        const supplierProduct = await SupplierProduct.findOne({
          where: { supplier_id: supplier.id, variant_id: line.variant.id, is_active: true },
          transaction
        });
        if (supplierProduct && supplierProduct.supplier_cost_minor !== null && supplierProduct.supplier_cost_minor !== undefined &&
            supplierProduct.currency_code === quote.currency_code && Number.isSafeInteger(Number(supplierProduct.supplier_cost_minor)) &&
            Number(supplierProduct.supplier_cost_minor) > 0) {
          sources.push({
            inventory,
            supplierId: supplier.id,
            supplierCostMinor: Number(supplierProduct.supplier_cost_minor),
            supplierCurrencyCode: supplierProduct.currency_code,
            fulfilmentSource: 'SUPPLIER'
          });
        }
      }
      sources.sort((a, b) => {
        if (a.supplierId === null && b.supplierId !== null) return -1;
        if (a.supplierId !== null && b.supplierId === null) return 1;
        return Number(a.inventory.id) - Number(b.inventory.id);
      });

      let remaining = line.cartItem.quantity;
      for (const source of sources) {
        if (remaining <= 0) break;
        const available = source.inventory.quantity_on_hand - source.inventory.quantity_reserved;
        if (available <= 0) continue;
        const allocated = Math.min(available, remaining);
        await source.inventory.update({
          quantity_reserved: source.inventory.quantity_reserved + allocated
        }, { transaction });
        const reservation = await StockReservation.create({
          inventory_id: source.inventory.id,
          quantity: allocated,
          reference_type: 'ORDER',
          reference_id: String(order.id),
          status: 'ACTIVE',
          expires_at: reservationExpiresAt
        }, { transaction });
        await OrderItem.create({
          order_id: order.id,
          product_id: line.product.id,
          variant_id: line.variant.id,
          inventory_id: source.inventory.id,
          stock_reservation_id: reservation.id,
          supplier_id: source.supplierId,
          supplier_cost_minor: source.supplierId === null ? null : source.supplierCostMinor,
          supplier_currency_code: source.supplierId === null ? null : source.supplierCurrencyCode,
          product_name_snapshot: line.product.name,
          sku_snapshot: line.variant.sku,
          size_snapshot: line.variant.size,
          color_snapshot: line.variant.color,
          fulfilment_source: source.fulfilmentSource,
          quantity: allocated,
          unit_price_minor: line.unitPrice,
          line_total_minor: safeMinor(line.unitPrice * allocated, 'allocated line total')
        }, { transaction });
        remaining -= allocated;
      }
      if (remaining > 0) {
        throw fail(409, `Insufficient available stock for ${line.product.name}. Your order was not created; no stock was reserved.`);
      }
    }

    await ShippingQuote.update({ status: 'CONSUMED' }, { where: { id: quote.id, status: 'ACTIVE' }, transaction });
    await CartItem.destroy({ where: { cart_id: cart.id }, transaction });
    await cart.update({ currency_code: null }, { transaction });

    const savedOrder = await Order.findByPk(order.id, {
      include: [{ model: OrderItem, as: 'items' }],
      transaction
    });
    await enqueueNotification({
      transaction,
      userId,
      type: 'ORDER_PLACED',
      title: 'Your order has been placed',
      message: `Order ${order.order_number} has been created and is awaiting payment.`,
      data: { order_id: String(order.id), order_number: order.order_number },
      dedupeKey: `order-placed:${order.id}`
    });
    return { order: savedOrder, alreadyCreated: false };
  });
};



const customerOrderIncludes = [
  {
    model: OrderItem,
    as: 'items',
    attributes: [
      'id', 'product_name_snapshot', 'sku_snapshot', 'size_snapshot',
      'color_snapshot', 'quantity', 'unit_price_minor', 'line_total_minor',
      'fulfilment_source'
    ]
  },
  {
    model: require('../models').Payment,
    as: 'payments',
    attributes: ['id', 'provider', 'provider_reference', 'amount_minor', 'currency_code', 'status', 'verified_at', 'createdAt']
  },
  {
    model: require('../models').Refund,
    as: 'refunds',
    attributes: ['id', 'amount_minor', 'currency_code', 'reason', 'status', 'processed_at', 'completed_at', 'createdAt']
  },
  {
    model: require('../models').Shipment,
    as: 'shipments',
    attributes: [
      'id', 'carrier_slug', 'carrier_name', 'tracking_number', 'tracking_url',
      'status', 'estimated_delivery_at', 'delivered_at', 'last_event_at', 'createdAt'
    ],
    include: [{
      model: require('../models').ShipmentCheckpoint,
      as: 'checkpoints',
      attributes: [
        'id', 'status', 'message', 'location', 'city', 'state',
        'country_code', 'checkpoint_at'
      ]
    }]
  }
];

const listCustomerOrders = async ({ userId, page = 1, limit = 10 }) => {
  const safePage = Math.min(100000, Math.max(1, Number.parseInt(page, 10) || 1));
  const safeLimit = Math.min(50, Math.max(1, Number.parseInt(limit, 10) || 10));
  const result = await Order.findAndCountAll({
    where: { user_id: userId },
    attributes: [
      'id', 'order_number', 'currency_code', 'subtotal_minor', 'shipping_minor',
      'discount_minor', 'total_minor', 'order_status', 'payment_status',
      'fulfilment_status', 'reservation_expires_at', 'delivered_at',
      'createdAt', 'updatedAt'
    ],
    include: customerOrderIncludes,
    distinct: true,
    order: [['createdAt', 'DESC'], ['id', 'DESC']],
    limit: safeLimit,
    offset: (safePage - 1) * safeLimit
  });

  return {
    orders: result.rows,
    pagination: {
      page: safePage,
      limit: safeLimit,
      total: result.count,
      total_pages: Math.ceil(result.count / safeLimit)
    }
  };
};

const getCustomerOrder = async ({ userId, orderId }) => {
  if (typeof orderId !== 'string' || !/^\d+$/.test(orderId) || /^0+$/.test(orderId)) {
    throw fail(400, 'A valid order ID is required.');
  }
  const order = await Order.findOne({
    where: { id: orderId, user_id: userId },
    attributes: [
      'id', 'order_number', 'shipping_address', 'billing_address',
      'currency_code', 'subtotal_minor', 'shipping_minor', 'discount_minor',
      'total_minor', 'order_status', 'payment_status', 'fulfilment_status',
      'reservation_expires_at', 'delivered_at', 'return_window_ends_at',
      'createdAt', 'updatedAt'
    ],
    include: customerOrderIncludes
  });
  if (!order) throw fail(404, 'Order not found.');
  return order;
};


const listAdminOrders = async ({ page = 1, limit = 20, status, paymentStatus }) => {
  const safePage = Math.min(100000, Math.max(1, Number.parseInt(page, 10) || 1));
  const safeLimit = Math.min(100, Math.max(1, Number.parseInt(limit, 10) || 20));
  const where = {};
  if (status) where.order_status = status;
  if (paymentStatus) where.payment_status = paymentStatus;
  const result = await Order.findAndCountAll({
    where,
    attributes: [
      'id', 'user_id', 'order_number', 'shipping_address', 'currency_code',
      'subtotal_minor', 'shipping_minor', 'discount_minor', 'total_minor',
      'order_status', 'payment_status', 'fulfilment_status',
      'reservation_expires_at', 'delivered_at', 'createdAt', 'updatedAt'
    ],
    include: customerOrderIncludes,
    distinct: true,
    order: [['createdAt', 'DESC'], ['id', 'DESC']],
    limit: safeLimit,
    offset: (safePage - 1) * safeLimit
  });
  return {
    orders: result.rows,
    pagination: { page: safePage, limit: safeLimit, total: result.count, total_pages: Math.ceil(result.count / safeLimit) }
  };
};

const getAdminOrder = async ({ orderId }) => {
  if (typeof orderId !== 'string' || !/^\d+$/.test(orderId) || /^0+$/.test(orderId)) {
    throw fail(400, 'A valid order ID is required.');
  }
  const order = await Order.findByPk(orderId, {
    attributes: [
      'id', 'user_id', 'order_number', 'shipping_address', 'billing_address',
      'currency_code', 'subtotal_minor', 'shipping_minor', 'discount_minor',
      'total_minor', 'order_status', 'payment_status', 'fulfilment_status',
      'reservation_expires_at', 'delivered_at', 'createdAt', 'updatedAt'
    ],
    include: customerOrderIncludes
  });
  if (!order) throw fail(404, 'Order not found.');
  return order;
};


const markOrderProcessing = async ({ orderId, adminUserId }) => {
  if (typeof orderId !== 'string' || !orderId.length || !Array.from(orderId).every((character) => character >= '0' && character <= '9') || /^0+$/.test(orderId)) {
    throw fail(400, 'A valid order ID is required.');
  }
  return sequelize.transaction(async (transaction) => {
    const order = await Order.findByPk(orderId, { transaction, lock: transaction.LOCK.UPDATE });
    if (!order) throw fail(404, 'Order not found.');
    if (order.payment_status !== 'PAID') throw fail(409, 'Only fully paid orders can be marked as processing.');
    if (order.order_status !== 'CONFIRMED') throw fail(409, 'Only confirmed orders can be marked as processing.');
    const shipment = await require('../models').Shipment.findOne({ where: { order_id: order.id }, transaction });
    if (shipment) throw fail(409, 'A shipment is already registered for this order.');
    await order.update({ order_status: 'PROCESSING' }, { transaction });
    await enqueueNotification({
      transaction, userId: order.user_id, type: 'ORDER_PROCESSING',
      title: 'We are preparing your order',
      message: `Your order ${order.order_number} is now being prepared by our team.`,
      data: { order_id: String(order.id), order_number: order.order_number },
      dedupeKey: `order-processing:${order.id}`
    });
    return { id: order.id, order_number: order.order_number, order_status: order.order_status, payment_status: order.payment_status, fulfilment_status: order.fulfilment_status };
  });
};

module.exports = { createOrder, listCustomerOrders, getCustomerOrder, listAdminOrders, getAdminOrder, markOrderProcessing };