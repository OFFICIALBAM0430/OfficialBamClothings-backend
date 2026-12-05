'use strict';

jest.mock('../config/database', () => ({
  sequelize: {
    transaction: jest.fn(async (...args) => args[args.length - 1]({
      LOCK: { UPDATE: 'UPDATE' }
    }))
  }
}));

jest.mock('../models', () => ({
  Supplier: { findByPk: jest.fn() },
  SupplierProduct: { findOne: jest.fn() },
  InventoryLocation: { findByPk: jest.fn() },
  Inventory: { findOrCreate: jest.fn(), findByPk: jest.fn() },
  InventoryMovement: { create: jest.fn() },
  StockReservation: {}
}));

const { Inventory, InventoryLocation, InventoryMovement } = require('../models');
const { sequelize } = require('../config/database');
const { receiveStock } = require('../services/inventory.service');

describe('inventory stock receipt locking', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('reloads an existing inventory row with an UPDATE lock before increasing stock', async () => {
    const staleInventory = { id: '19', quantity_on_hand: 10 };
    const lockedInventory = {
      id: '19',
      quantity_on_hand: 10,
      update: jest.fn(async (values) => Object.assign(lockedInventory, values)),
      reload: jest.fn(async () => lockedInventory)
    };

    InventoryLocation.findByPk.mockResolvedValue({
      id: '4',
      is_active: true,
      supplier_id: null
    });
    Inventory.findOrCreate.mockResolvedValue([staleInventory, false]);
    Inventory.findByPk.mockResolvedValue(lockedInventory);
    InventoryMovement.create.mockResolvedValue({ id: 'movement-1' });

    const result = await receiveStock({
      variantId: '8',
      locationId: '4',
      supplierId: null,
      quantity: 5
    });

    expect(Inventory.findByPk).toHaveBeenCalledWith('19', expect.objectContaining({
      lock: 'UPDATE'
    }));
    expect(lockedInventory.update).toHaveBeenCalledWith(
      { quantity_on_hand: 15 },
      expect.objectContaining({ transaction: expect.any(Object) })
    );
    expect(InventoryMovement.create).toHaveBeenCalledWith(expect.objectContaining({
      quantity_before: 10,
      quantity_after: 15
    }), expect.objectContaining({ transaction: expect.any(Object) }));
    expect(result).toBe(lockedInventory);
    expect(sequelize.transaction).toHaveBeenCalled();
  });
});
