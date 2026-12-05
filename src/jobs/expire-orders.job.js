'use strict';

const { Op } = require('sequelize');
const { sequelize } = require('../config/database');
const { Order, Payment, StockReservation, Inventory } = require('../models');

const expirePendingOrders = async () => {
  const dueOrders = await Order.findAll({
    attributes: ['id'],
    where: {
      order_status: 'PENDING_PAYMENT',
      payment_status: 'UNPAID',
      reservation_expires_at: { [Op.lte]: new Date() }
    },
    order: [['reservation_expires_at', 'ASC']],
    limit: 50
  });

  let expiredCount = 0;
  for (const candidate of dueOrders) {
    try {
      const expired = await sequelize.transaction(async (transaction) => {
        const order = await Order.findByPk(candidate.id, {
          transaction,
          lock: transaction.LOCK.UPDATE
        });
        if (!order || order.order_status !== 'PENDING_PAYMENT' || order.payment_status !== 'UNPAID' ||
            new Date(order.reservation_expires_at).getTime() > Date.now()) return false;

        const reservations = await StockReservation.findAll({
          where: { reference_type: 'ORDER', reference_id: String(order.id), status: 'ACTIVE' },
          transaction,
          order: [['inventory_id', 'ASC']],
          lock: transaction.LOCK.UPDATE
        });
        for (const reservation of reservations) {
          const inventory = await Inventory.findByPk(reservation.inventory_id, {
            transaction,
            lock: transaction.LOCK.UPDATE
          });
          if (!inventory || inventory.quantity_reserved < reservation.quantity) {
            throw new Error(`Reserved inventory mismatch while expiring order ${order.id}.`);
          }
          await inventory.update({
            quantity_reserved: inventory.quantity_reserved - reservation.quantity
          }, { transaction });
          await reservation.update({
            status: 'RELEASED',
            released_at: new Date()
          }, { transaction });
        }

        await Payment.update(
          { status: 'EXPIRED' },
          { where: { order_id: order.id, status: 'PENDING' }, transaction }
        );
        await order.update({
          order_status: 'CANCELLED',
          payment_status: 'EXPIRED'
        }, { transaction });
        return true;
      });
      if (expired) expiredCount += 1;
    } catch (error) {
      console.error(`Could not expire order ${candidate.id}:`, error.message);
    }
  }
  return expiredCount;
};

const startOrderExpiryJob = () => {
  const run = async () => {
    try {
      const count = await expirePendingOrders();
      if (count) console.log(`Expired ${count} unpaid order(s) and released stock reservations.`);
    } catch (error) {
      console.error('Order expiry job failed:', error.message);
    }
  };
  run();
  const interval = setInterval(run, 60 * 1000);
  if (typeof interval.unref === 'function') interval.unref();
  return interval;
};

module.exports = { expirePendingOrders, startOrderExpiryJob };