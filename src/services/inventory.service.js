'use strict';

const {
  sequelize
} = require('../config/database');

const {
  Supplier,
  SupplierProduct,
  InventoryLocation,
  Inventory,
  InventoryMovement,
  StockReservation
} = require('../models');

const { Transaction } = require('sequelize');

const isPositiveInteger = (value) =>
  Number.isSafeInteger(Number(value)) && Number(value) > 0;

const isNonNegativeInteger = (value) =>
  Number.isSafeInteger(Number(value)) && Number(value) >= 0;

const assertPositiveInteger = (value, fieldName) => {
  if (!isPositiveInteger(value)) {
    const error = new Error(`${fieldName} must be a positive integer`);
    error.statusCode = 400;
    throw error;
  }
};

const assertNonNegativeInteger = (value, fieldName) => {
  if (!isNonNegativeInteger(value)) {
    const error = new Error(`${fieldName} must be a non-negative integer`);
    error.statusCode = 400;
    throw error;
  }
};

const notFound = (message) => {
  const error = new Error(message);
  error.statusCode = 404;
  return error;
};

const conflict = (message) => {
  const error = new Error(message);
  error.statusCode = 409;
  return error;
};

const validateStockSource = async ({
  supplierId,
  locationId,
  variantId,
  transaction
}) => {
  const location = await InventoryLocation.findByPk(locationId, {
    transaction,
    lock: transaction.LOCK.UPDATE
  });

  if (!location || !location.is_active) {
    throw notFound('Active inventory location not found');
  }

  if (supplierId === null || supplierId === undefined) {
    if (location.supplier_id !== null) {
      throw conflict('Own inventory must use an own-warehouse location');
    }
    return { location, supplier: null };
  }

  const supplier = await Supplier.findByPk(supplierId, {
    transaction,
    lock: transaction.LOCK.UPDATE
  });

  if (!supplier || supplier.status !== 'ACTIVE') {
    throw conflict('Supplier must exist and have ACTIVE status');
  }

  if (String(location.supplier_id) !== String(supplierId)) {
    throw conflict('Inventory location does not belong to the selected supplier');
  }

  const supplierProduct = await SupplierProduct.findOne({
    where: {
      supplier_id: supplierId,
      variant_id: variantId,
      is_active: true
    },
    transaction,
    lock: transaction.LOCK.UPDATE
  });

  if (!supplierProduct) {
    throw conflict('Supplier is not approved to fulfil this product variant');
  }

  return { location, supplier };
};

const findOrCreateInventory = async ({
  variantId,
  locationId,
  supplierId = null,
  transaction
}) => {
  const where = {
    variant_id: variantId,
    location_id: locationId,
    supplier_id: supplierId
  };

  // Sequelize uses an internal savepoint for findOrCreate when a transaction
  // is supplied, so a concurrent unique-index conflict does not poison the
  // outer stock-receipt transaction.
  const [inventory] = await Inventory.findOrCreate({
    where,
    defaults: where,
    transaction
  });

  // findOrCreate does not guarantee that an existing row is locked. Always
  // reload it under UPDATE lock before any stock quantity read-modify-write.
  const lockedInventory = await Inventory.findByPk(inventory.id, {
    transaction,
    lock: transaction.LOCK.UPDATE
  });
  if (!lockedInventory) throw conflict('Inventory record could not be locked for stock update');
  return lockedInventory;
};

const receiveStock = async ({
  variantId,
  locationId,
  supplierId = null,
  quantity,
  createdBy = null,
  notes = null,
  referenceType = 'STOCK_RECEIPT',
  referenceId = null
}) => {
  assertPositiveInteger(variantId, 'variantId');
  assertPositiveInteger(locationId, 'locationId');
  assertPositiveInteger(quantity, 'quantity');

  return sequelize.transaction(
    { isolationLevel: Transaction.ISOLATION_LEVELS.READ_COMMITTED },
    async (transaction) => {
      await validateStockSource({
        supplierId,
        locationId,
        variantId,
        transaction
      });

      const inventory = await findOrCreateInventory({
        variantId,
        locationId,
        supplierId,
        transaction
      });

      const before = Number(inventory.quantity_on_hand);
      const after = before + Number(quantity);
      if (!Number.isSafeInteger(after)) throw conflict('Stock quantity exceeds the supported integer range');

      await inventory.update({
        quantity_on_hand: after
      }, { transaction });

      await InventoryMovement.create({
        inventory_id: inventory.id,
        movement_type: 'RECEIPT',
        quantity: Number(quantity),
        quantity_before: before,
        quantity_after: after,
        reference_type: referenceType,
        reference_id: referenceId,
        notes,
        created_by: createdBy
      }, { transaction });

      return inventory.reload({ transaction });
    }
  );
};

const adjustStock = async ({
  inventoryId,
  quantityChange,
  createdBy = null,
  notes = null,
  referenceId = null
}) => {
  assertPositiveInteger(inventoryId, 'inventoryId');

  if (!Number.isSafeInteger(Number(quantityChange)) || Number(quantityChange) === 0) {
    const error = new Error('quantityChange must be a non-zero integer');
    error.statusCode = 400;
    throw error;
  }

  return sequelize.transaction(async (transaction) => {
    const inventory = await Inventory.findByPk(inventoryId, {
      transaction,
      lock: transaction.LOCK.UPDATE
    });

    if (!inventory) throw notFound('Inventory record not found');

    const before = Number(inventory.quantity_on_hand);
    const after = before + Number(quantityChange);

    if (!Number.isSafeInteger(after)) throw conflict('Stock quantity exceeds the supported integer range');
    if (after < 0) {
      throw conflict('Stock adjustment would make on-hand quantity negative');
    }

    if (after < inventory.quantity_reserved) {
      throw conflict('Stock adjustment cannot reduce stock below reserved quantity');
    }

    await inventory.update({ quantity_on_hand: after }, { transaction });

    await InventoryMovement.create({
      inventory_id: inventory.id,
      movement_type: 'ADJUSTMENT',
      quantity: Number(quantityChange),
      quantity_before: before,
      quantity_after: after,
      reference_type: 'MANUAL_ADJUSTMENT',
      reference_id: referenceId,
      notes,
      created_by: createdBy
    }, { transaction });

    return inventory.reload({ transaction });
  });
};

const reserveStock = async ({
  inventoryId,
  quantity,
  referenceType,
  referenceId,
  expiresAt = null
}) => {
  assertPositiveInteger(inventoryId, 'inventoryId');
  assertPositiveInteger(quantity, 'quantity');

  if (!referenceType || !referenceId) {
    const error = new Error('referenceType and referenceId are required');
    error.statusCode = 400;
    throw error;
  }

  if (expiresAt && new Date(expiresAt).getTime() <= Date.now()) {
    const error = new Error('expiresAt must be a future date');
    error.statusCode = 400;
    throw error;
  }

  return sequelize.transaction(async (transaction) => {
    const inventory = await Inventory.findByPk(inventoryId, {
      transaction,
      lock: transaction.LOCK.UPDATE
    });

    if (!inventory) throw notFound('Inventory record not found');

    const existingReservation = await StockReservation.findOne({
      where: { inventory_id: inventoryId, reference_type: referenceType, reference_id: referenceId, status: 'ACTIVE' },
      transaction,
      lock: transaction.LOCK.UPDATE
    });

    if (existingReservation) {
      throw conflict('An active reservation already exists for this reference');
    }

    const available = inventory.quantity_on_hand - inventory.quantity_reserved;

    if (available < Number(quantity)) {
      throw conflict('Insufficient available stock');
    }

    await inventory.update({
      quantity_reserved: inventory.quantity_reserved + Number(quantity)
    }, { transaction });

    const reservation = await StockReservation.create({
      inventory_id: inventory.id,
      quantity: Number(quantity),
      reference_type: referenceType,
      reference_id: referenceId,
      status: 'ACTIVE',
      expires_at: expiresAt
    }, { transaction });

    return reservation;
  });
};

const releaseReservation = async (reservationId) => {
  assertPositiveInteger(reservationId, 'reservationId');

  return sequelize.transaction(async (transaction) => {
    const reservation = await StockReservation.findByPk(reservationId, {
      transaction,
      lock: transaction.LOCK.UPDATE
    });

    if (!reservation) throw notFound('Stock reservation not found');

    if (reservation.status !== 'ACTIVE') {
      throw conflict('Only active reservations can be released');
    }

    const inventory = await Inventory.findByPk(reservation.inventory_id, {
      transaction,
      lock: transaction.LOCK.UPDATE
    });

    if (!inventory) throw notFound('Inventory record not found');

    if (inventory.quantity_reserved < reservation.quantity) {
      throw conflict('Reserved stock is inconsistent; manual review is required');
    }

    await inventory.update({
      quantity_reserved: inventory.quantity_reserved - reservation.quantity
    }, { transaction });

    await reservation.update({
      status: 'RELEASED',
      released_at: new Date()
    }, { transaction });

    return reservation;
  });
};

const fulfillReservation = async ({
  reservationId,
  createdBy = null,
  notes = null
}) => {
  assertPositiveInteger(reservationId, 'reservationId');

  return sequelize.transaction(async (transaction) => {
    const reservation = await StockReservation.findByPk(reservationId, {
      transaction,
      lock: transaction.LOCK.UPDATE
    });

    if (!reservation) throw notFound('Stock reservation not found');

    if (reservation.status !== 'ACTIVE') {
      throw conflict('Only active reservations can be fulfilled');
    }

    if (reservation.expires_at && new Date(reservation.expires_at) <= new Date()) {
      throw conflict('Stock reservation has expired');
    }

    const inventory = await Inventory.findByPk(reservation.inventory_id, {
      transaction,
      lock: transaction.LOCK.UPDATE
    });

    if (!inventory) throw notFound('Inventory record not found');

    if (
      inventory.quantity_reserved < reservation.quantity ||
      inventory.quantity_on_hand < reservation.quantity
    ) {
      throw conflict('Reserved stock is inconsistent; manual review is required');
    }

    const before = inventory.quantity_on_hand;
    const after = before - reservation.quantity;

    await inventory.update({
      quantity_on_hand: after,
      quantity_reserved: inventory.quantity_reserved - reservation.quantity
    }, { transaction });

    await reservation.update({
      status: 'FULFILLED',
      released_at: new Date()
    }, { transaction });

    await InventoryMovement.create({
      inventory_id: inventory.id,
      movement_type: 'FULFILMENT',
      quantity: -reservation.quantity,
      quantity_before: before,
      quantity_after: after,
      reference_type: reservation.reference_type,
      reference_id: reservation.reference_id,
      notes,
      created_by: createdBy
    }, { transaction });

    return {
      reservation,
      inventory: await inventory.reload({ transaction })
    };
  });
};

module.exports = {
  receiveStock,
  adjustStock,
  reserveStock,
  releaseReservation,
  fulfillReservation
};
