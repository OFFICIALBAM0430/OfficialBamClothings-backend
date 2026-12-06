'use strict';

const { Transaction } = require('sequelize');
const { sequelize } = require('../config/database');
const { User, Address, ShippingQuote } = require('../models');

const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const publicFields = [
  'id', 'address_type', 'recipient_name', 'phone', 'country_code', 'country',
  'state', 'city', 'postal_code', 'address_line_1', 'address_line_2',
  'delivery_instructions', 'is_default', 'created_at', 'updated_at'
];

const listAddresses = async (userId) => Address.findAll({
  where: { user_id: userId },
  attributes: publicFields,
  order: [['is_default', 'DESC'], ['created_at', 'ASC'], ['id', 'ASC']]
});

const createAddress = async (userId, input) => sequelize.transaction({
  isolationLevel: Transaction.ISOLATION_LEVELS.SERIALIZABLE
}, async (transaction) => {
  const user = await User.findByPk(userId, { transaction, lock: transaction.LOCK.UPDATE });
  if (!user) throw fail(404, 'Customer account not found.');
  const existingCount = await Address.count({ where: { user_id: userId }, transaction });
  const makeDefault = input.is_default === true || existingCount === 0;
  if (makeDefault) {
    await Address.update({ is_default: false }, { where: { user_id: userId, is_default: true }, transaction });
  }
  const address = await Address.create({
    ...input,
    user_id: userId,
    is_default: makeDefault
  }, { transaction });
  return address;
});

const updateAddress = async (userId, addressId, input) => sequelize.transaction({
  isolationLevel: Transaction.ISOLATION_LEVELS.SERIALIZABLE
}, async (transaction) => {
  const user = await User.findByPk(userId, { transaction, lock: transaction.LOCK.UPDATE });
  if (!user) throw fail(404, 'Customer account not found.');
  const address = await Address.findOne({
    where: { id: addressId, user_id: userId },
    transaction,
    lock: transaction.LOCK.UPDATE
  });
  if (!address) throw fail(404, 'Address not found.');

  if (input.is_default === true) {
    await Address.update({ is_default: false }, {
      where: { user_id: userId, is_default: true },
      transaction
    });
  }
  await address.update(input, { transaction });

  // Address changes invalidate outstanding destination-specific shipping quotes.
  await ShippingQuote.update({ status: 'SUPERSEDED' }, {
    where: { shipping_address_id: address.id, status: 'ACTIVE' },
    transaction
  });

  if (input.is_default === false && address.is_default === false) {
    const anotherDefault = await Address.findOne({
      where: { user_id: userId, is_default: true },
      transaction
    });
    if (!anotherDefault) {
      const replacement = await Address.findOne({
        where: { user_id: userId },
        order: [['created_at', 'ASC'], ['id', 'ASC']],
        transaction,
        lock: transaction.LOCK.UPDATE
      });
      if (replacement) await replacement.update({ is_default: true }, { transaction });
    }
  }
  return address;
});

const deleteAddress = async (userId, addressId) => sequelize.transaction({
  isolationLevel: Transaction.ISOLATION_LEVELS.SERIALIZABLE
}, async (transaction) => {
  const user = await User.findByPk(userId, { transaction, lock: transaction.LOCK.UPDATE });
  if (!user) throw fail(404, 'Customer account not found.');
  const address = await Address.findOne({
    where: { id: addressId, user_id: userId },
    transaction,
    lock: transaction.LOCK.UPDATE
  });
  if (!address) throw fail(404, 'Address not found.');
  const quoteCount = await ShippingQuote.count({
    where: { shipping_address_id: address.id },
    transaction
  });
  if (quoteCount > 0) {
    throw fail(409, 'This address is linked to shipping or order history and cannot be deleted. Edit it or save another address instead.');
  }
  const wasDefault = address.is_default;
  await address.destroy({ transaction });
  if (wasDefault) {
    const replacement = await Address.findOne({
      where: { user_id: userId },
      order: [['created_at', 'ASC'], ['id', 'ASC']],
      transaction,
      lock: transaction.LOCK.UPDATE
    });
    if (replacement) await replacement.update({ is_default: true }, { transaction });
  }
  return { deleted: true, default_address_reassigned: wasDefault };
});

module.exports = { listAddresses, createAddress, updateAddress, deleteAddress };
