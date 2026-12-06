'use strict';

jest.mock('../config/database', () => ({
  sequelize: { transaction: jest.fn() }
}));

jest.mock('../models', () => ({
  Cart: {}, CartItem: {}, Product: {}, ProductVariant: {}, Address: {},
  Inventory: {}, InventoryLocation: {}, Supplier: {}, SupplierProduct: {},
  StockReservation: {}, Order: { findAndCountAll: jest.fn(), findOne: jest.fn() },
  OrderItem: {}, ShippingQuote: {}, Payment: {}, Refund: {}, Shipment: {},
  ShipmentCheckpoint: {}
}));

const { Order } = require('../models');
const service = require('../services/order.service');

describe('customer order history service', () => {
  beforeEach(() => jest.clearAllMocks());

  test('lists only the authenticated customer orders with bounded pagination', async () => {
    const rows = [{ id: '101', order_number: 'OBC-101' }];
    Order.findAndCountAll.mockResolvedValue({ rows, count: 21 });

    const result = await service.listCustomerOrders({ userId: '7', page: '2', limit: '10' });

    expect(result).toEqual({
      orders: rows,
      pagination: { page: 2, limit: 10, total: 21, total_pages: 3 }
    });
    expect(Order.findAndCountAll).toHaveBeenCalledWith(expect.objectContaining({
      where: { user_id: '7' },
      limit: 10,
      offset: 10,
      distinct: true,
      order: [['createdAt', 'DESC'], ['id', 'DESC']]
    }));
  });

  test('caps the requested page size at fifty', async () => {
    Order.findAndCountAll.mockResolvedValue({ rows: [], count: 0 });

    const result = await service.listCustomerOrders({ userId: '7', page: '0', limit: '500' });

    expect(result.pagination).toEqual({ page: 1, limit: 50, total: 0, total_pages: 0 });
    expect(Order.findAndCountAll).toHaveBeenCalledWith(expect.objectContaining({
      limit: 50,
      offset: 0
    }));
  });

  test('returns a customer order only when its ID and owner both match', async () => {
    const order = { id: '101', user_id: '7', order_number: 'OBC-101' };
    Order.findOne.mockResolvedValue(order);

    await expect(service.getCustomerOrder({ userId: '7', orderId: '101' })).resolves.toBe(order);

    expect(Order.findOne).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: '101', user_id: '7' },
      include: expect.arrayContaining([
        expect.objectContaining({ as: 'items' }),
        expect.objectContaining({ as: 'payments' }),
        expect.objectContaining({ as: 'refunds' }),
        expect.objectContaining({ as: 'shipments' })
      ])
    }));
  });

  test('does not reveal an order belonging to another customer', async () => {
    Order.findOne.mockResolvedValue(null);

    await expect(service.getCustomerOrder({ userId: '7', orderId: '101' }))
      .rejects.toMatchObject({ statusCode: 404, message: 'Order not found.' });

    expect(Order.findOne).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: '101', user_id: '7' }
    }));
  });

  test('rejects malformed order IDs before querying the database', async () => {
    await expect(service.getCustomerOrder({ userId: '7', orderId: '../101' }))
      .rejects.toMatchObject({ statusCode: 400 });
    expect(Order.findOne).not.toHaveBeenCalled();
  });
});
