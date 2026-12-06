'use strict';

const crypto = require('crypto');
const { Op } = require('sequelize');
const { sequelize } = require('../config/database');
const { Order, Shipment, ShipmentCheckpoint, MerchantRelease } = require('../models');
const { enqueueNotification } = require('./notification-outbox.service');
const aftership = require('../config/aftership');
const { sendOperationalAlert } = require('./operational-alert.service');

const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const RETURN_WINDOW_MS = 2 * 24 * 60 * 60 * 1000;

const mapStatus = (tag) => ({
  Pending: 'PENDING',
  InfoReceived: 'INFO_RECEIVED',
  InTransit: 'IN_TRANSIT',
  OutForDelivery: 'OUT_FOR_DELIVERY',
  Delivered: 'DELIVERED',
  Exception: 'EXCEPTION',
  Failed: 'FAILED',
  Expired: 'EXPIRED'
}[tag] || 'IN_TRANSIT');

const safeDate = (value, fallback = new Date()) => {
  if (!value) return fallback;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? fallback : date;
};

const createShipment = async ({ orderId, adminUserId, trackingNumber, carrierSlug }) => {
  const order = await Order.findByPk(orderId);
  if (!order) throw fail(404, 'Order not found.');
  if (order.delivered_at || await MerchantRelease.findOne({ where: { order_id: order.id } })) {
    throw fail(409, 'This order has already been delivered or released and cannot receive another shipment.');
  }
  if (!['PAID', 'PARTIALLY_REFUNDED'].includes(order.payment_status) ||
      ['CANCELLED', 'REFUNDED', 'PENDING_PAYMENT'].includes(order.order_status)) {
    throw fail(409, 'Only a paid order can be shipped.');
  }

  let shipment = await Shipment.findOne({
    where: {
      order_id: order.id,
      provider: 'AFTERSHIP',
      tracking_number: trackingNumber.trim()
    }
  });
  if (shipment) {
    if (shipment.status !== 'REGISTRATION_FAILED') {
      throw fail(409, 'This tracking number is already registered for this order.');
    }
    await shipment.update({
      status: 'REGISTERING',
      carrier_slug: carrierSlug ? carrierSlug.toLowerCase() : shipment.carrier_slug,
      created_by: adminUserId
    });
  } else {
    try {
      shipment = await Shipment.create({
        order_id: order.id,
        carrier_slug: carrierSlug ? carrierSlug.toLowerCase() : 'unrecognized',
        tracking_number: trackingNumber.trim(),
        provider: 'AFTERSHIP',
        status: 'REGISTERING',
        created_by: adminUserId
      });
    } catch (error) {
      if (error.name === 'SequelizeUniqueConstraintError') {
        throw fail(409, 'This carrier tracking number is already registered.');
      }
      throw error;
    }
  }

  let providerTracking;
  try {
    providerTracking = await aftership.createTracking({
      trackingNumber: shipment.tracking_number,
      carrierSlug: carrierSlug || null,
      orderId: order.id,
      orderNumber: order.order_number
    });
  } catch (error) {
    await shipment.update({ status: 'REGISTRATION_FAILED' });
    throw error;
  }

  try {
    await sequelize.transaction(async (transaction) => {
      await shipment.update({
        provider_tracking_id: providerTracking.id,
        carrier_slug: providerTracking.slug || shipment.carrier_slug,
        tracking_url: providerTracking.aftership_tracking_url || providerTracking.courier_tracking_link || null,
        estimated_delivery_at: providerTracking.courier_estimated_delivery_date &&
          (providerTracking.courier_estimated_delivery_date.estimated_delivery_date ||
           providerTracking.courier_estimated_delivery_date.estimated_delivery_date_max)
          ? safeDate(providerTracking.courier_estimated_delivery_date.estimated_delivery_date ||
            providerTracking.courier_estimated_delivery_date.estimated_delivery_date_max, null)
          : null,
        status: mapStatus(providerTracking.tag || 'InfoReceived'),
        latest_event: providerTracking
      }, { transaction });
      await order.update({ fulfilment_status: 'SHIPPED' }, { transaction });
      await enqueueNotification({
        transaction,
        userId: order.user_id,
        type: 'ORDER_SHIPPED',
        title: 'Your order has shipped',
        message: `A shipment for order ${order.order_number} has been registered.`,
        data: { order_id: String(order.id), order_number: order.order_number, shipment_id: String(shipment.id) },
        dedupeKey: `shipment-created:${shipment.id}`
      });
    });
    return shipment;
  } catch (error) {
    // The carrier already accepted the tracking registration. Do not mark it
    // as failed if only our local transaction/outbox insert failed.
    console.error('Shipment state or notification outbox transaction failed:', shipment.id, error.message);
    throw error;
  }
};

const applyDeliveryToOrder = async (orderId, deliveredAt, transaction) => {
  const order = await Order.findByPk(orderId, { transaction, lock: transaction.LOCK.UPDATE });
  if (!order || order.delivered_at) return false;
  // A carrier event must never revive an order that was cancelled, refunded,
  // or placed under payment review after the parcel was registered.
  if (!['PAID', 'PARTIALLY_REFUNDED'].includes(order.payment_status) ||
      ['CANCELLED', 'REFUNDED', 'PAYMENT_REVIEW'].includes(order.order_status)) return false;
  const shipments = await Shipment.findAll({
    where: { order_id: orderId },
    transaction,
    lock: transaction.LOCK.UPDATE
  });
  if (!shipments.length || shipments.some((item) => item.status !== 'DELIVERED')) return false;
  const latestDelivery = shipments.reduce((latest, item) => {
    const candidate = item.delivered_at ? new Date(item.delivered_at) : deliveredAt;
    return candidate > latest ? candidate : latest;
  }, new Date(0));
  await order.update({
    delivered_at: latestDelivery,
    return_window_ends_at: new Date(latestDelivery.getTime() + RETURN_WINDOW_MS),
    delivered_by: null,
    fulfilment_status: 'DELIVERED',
    order_status: 'DELIVERED'
  }, { transaction });
  await enqueueNotification({
    transaction,
    userId: order.user_id,
    type: 'ORDER_DELIVERED',
    title: 'Your order has been delivered',
    message: `All shipments for order ${order.order_number} have been delivered.`,
    data: { order_id: String(order.id), order_number: order.order_number },
    dedupeKey: `order-delivered:${order.id}`
  });
  return true;
};

const handleTrackingWebhook = async (event) => {
  const tracking = event && event.msg;
  if (!event || typeof event.event !== 'string') return { ignored: true };

  // Pending-time events are operational signals, not customer-facing delivery
  // status changes. Keep them out of the order timeline and avoid persisting
  // provider payloads that are not needed for the alert.
  if (event.event === 'tracking_pending_time') {
    await sendOperationalAlert({
      event: 'AFTERSHIP_TRACKING_PENDING_TIME',
      summary: 'AfterShip reports a shipment has remained in Pending status beyond the configured threshold. Review the AfterShip dashboard and confirm the carrier has received the parcel.',
      errorCode: 'SHIPMENT_PENDING_THRESHOLD'
    });
    return { processed: true, pendingTimeAlert: true };
  }

  if (!tracking || event.event !== 'tracking_update') return { ignored: true };
  const shipment = await Shipment.findOne({
    where: {
      provider: 'AFTERSHIP',
      [Op.or]: [
        ...(tracking.id ? [{ provider_tracking_id: tracking.id }] : []),
        ...(tracking.tracking_number ? [{
          tracking_number: tracking.tracking_number,
          ...(tracking.slug ? { [Op.or]: [{ carrier_slug: tracking.slug }, { carrier_slug: 'unrecognized' }] } : {})
        }] : [])
      ]
    }
  });
  if (!shipment) return { ignored: true };

  const outcome = await sequelize.transaction(async (transaction) => {
    const locked = await Shipment.findByPk(shipment.id, { transaction, lock: transaction.LOCK.UPDATE });
    const checkpoints = Array.isArray(tracking.checkpoints) ? tracking.checkpoints : [];
    for (const point of checkpoints) {
      const checkpointAt = safeDate(point.checkpoint_time || point.created_at);
      const eventHash = String(point.hash || crypto.createHash('sha256')
        .update([tracking.id || '', point.checkpoint_time || '', point.tag || '', point.message || '', point.location || ''].join('|'))
        .digest('hex'));
      await ShipmentCheckpoint.findOrCreate({
        where: { shipment_id: locked.id, provider_event_hash: eventHash },
        defaults: {
          status: mapStatus(point.tag || tracking.tag),
          message: point.message || point.subtag_message || null,
          location: point.location || null,
          city: point.city || null,
          state: point.state || null,
          country_code: point.country_region || null,
          checkpoint_at: checkpointAt,
          raw_event: point
        },
        transaction
      });
    }

    const incomingAt = safeDate(
      tracking.updated_at || (checkpoints.length ? checkpoints[checkpoints.length - 1].checkpoint_time : null),
      safeDate(event.ts ? Number(event.ts) * 1000 : null)
    );
    const incomingStatus = mapStatus(tracking.tag);
    const previousStatus = locked.status;
    const isNewer = !locked.last_event_at || incomingAt.getTime() >= new Date(locked.last_event_at).getTime();
    const isDelivered = tracking.tag === 'Delivered';
    if (isNewer || isDelivered) {
      const deliveredAt = isDelivered
        ? safeDate(tracking.shipment_delivery_date ||
          (checkpoints.slice().reverse().find((point) => point.tag === 'Delivered') || {}).checkpoint_time,
          incomingAt)
        : null;
      await locked.update({
        status: incomingStatus,
        last_event_at: incomingAt,
        delivered_at: isDelivered ? (locked.delivered_at || deliveredAt) : locked.delivered_at,
        estimated_delivery_at: tracking.courier_estimated_delivery_date &&
          (tracking.courier_estimated_delivery_date.estimated_delivery_date ||
           tracking.courier_estimated_delivery_date.estimated_delivery_date_max)
          ? safeDate(tracking.courier_estimated_delivery_date.estimated_delivery_date ||
            tracking.courier_estimated_delivery_date.estimated_delivery_date_max, locked.estimated_delivery_at)
          : locked.estimated_delivery_at,
        tracking_url: tracking.aftership_tracking_url || tracking.courier_tracking_link || locked.tracking_url,
        latest_event: tracking
      }, { transaction });
      const shipmentMessages = {
        IN_TRANSIT: {
          type: 'SHIPMENT_IN_TRANSIT',
          title: 'Your order is on its way',
          message: 'Your shipment is moving through the carrier network.'
        },
        OUT_FOR_DELIVERY: {
          type: 'SHIPMENT_OUT_FOR_DELIVERY',
          title: 'Your order is out for delivery',
          message: 'Your shipment is out for delivery. Please make sure someone is available to receive it.'
        },
        EXCEPTION: {
          type: 'SHIPMENT_EXCEPTION',
          title: 'There is a delivery update',
          message: 'The carrier reported a delivery exception. We are monitoring the shipment and will share further updates.'
        },
        FAILED: {
          type: 'SHIPMENT_EXCEPTION',
          title: 'There is a delivery update',
          message: 'The carrier could not complete the shipment update. Please contact support if delivery is delayed.'
        }
      };
      const notification = shipmentMessages[incomingStatus];
      if (notification && incomingStatus !== previousStatus && !isDelivered) {
        const order = await Order.findByPk(locked.order_id, { transaction });
        if (order) {
          await enqueueNotification({
            transaction,
            userId: order.user_id,
            type: notification.type,
            title: notification.title,
            message: notification.message,
            data: {
              order_id: String(order.id),
              order_number: order.order_number,
              shipment_id: String(locked.id),
              shipment_status: incomingStatus
            },
            dedupeKey: `shipment-status:${locked.id}:${incomingStatus}:${incomingAt.toISOString()}`
          });
        }
      }
    }
    let orderDelivered = false;
    if (locked.status === 'DELIVERED') {
      orderDelivered = await applyDeliveryToOrder(locked.order_id, locked.delivered_at || incomingAt, transaction);
    }
    return { processed: true, shipmentId: locked.id, status: locked.status, orderDelivered, orderId: locked.order_id };
  });

  return outcome;
};

const getOrderTracking = async ({ orderId, userId, isAdmin = false }) => {
  const order = await Order.findByPk(orderId);
  if (!order || (!isAdmin && String(order.user_id) !== String(userId))) throw fail(404, 'Order not found.');
  const shipments = await Shipment.findAll({
    where: { order_id: order.id },
    include: [{ model: ShipmentCheckpoint, as: 'checkpoints', separate: true, order: [['checkpoint_at', 'DESC']] }],
    order: [['created_at', 'ASC']]
  });
  // Do not expose raw provider payloads: they can contain sender/recipient
  // contact details and other fields that are not needed by the storefront.
  return shipments.map((shipment) => ({
    id: shipment.id,
    carrier_slug: shipment.carrier_slug,
    tracking_number: shipment.tracking_number,
    status: shipment.status,
    tracking_url: shipment.tracking_url,
    estimated_delivery_at: shipment.estimated_delivery_at,
    delivered_at: shipment.delivered_at,
    checkpoints: (shipment.checkpoints || []).map((point) => ({
      status: point.status,
      message: point.message,
      location: point.location,
      city: point.city,
      state: point.state,
      country_code: point.country_code,
      checkpoint_at: point.checkpoint_at
    }))
  }));
};

module.exports = { createShipment, handleTrackingWebhook, getOrderTracking, mapStatus };
