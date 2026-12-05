'use strict';

jest.mock('../config/database', () => ({
  sequelize: {
    transaction: jest.fn(async (...args) => args[args.length - 1]({ LOCK: { UPDATE: 'UPDATE' } }))
  }
}));

jest.mock('../models', () => ({
  User: { findByPk: jest.fn() },
  Order: { findOne: jest.fn(), findByPk: jest.fn() },
  Payment: { findOne: jest.fn(), create: jest.fn(), findByPk: jest.fn() }
}));

jest.mock('../services/escrow-ledger.service', () => ({
  postPaymentToEscrow: jest.fn()
}));

jest.mock('../services/notification-outbox.service', () => ({
  enqueueNotification: jest.fn()
}));

const { Order, Payment, User } = require('../models');
const { sequelize } = require('../config/database');
const { initializePayment } = require('../services/paystack.service');

const order = {
  id: '101',
  user_id: '7',
  payment_status: 'UNPAID',
  order_status: 'PENDING_PAYMENT',
  reservation_expires_at: new Date(Date.now() + 30 * 60 * 1000),
  currency_code: 'NGN',
  total_minor: 250000
};

describe('Paystack payment initialization concurrency protection', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    process.env.PAYSTACK_SUPPORTED_CURRENCIES = 'NGN';
    Order.findOne.mockResolvedValue(order);
  });

  afterAll(() => {
    delete process.env.PAYSTACK_SUPPORTED_CURRENCIES;
  });

  test.each(['INITIATING', 'INITIATION_UNKNOWN'])(
    'does not create a second provider reference when an existing payment is %s',
    async (status) => {
      Payment.findOne.mockResolvedValue({
        id: '501',
        status,
        raw_response: null
      });

      await expect(initializePayment({ userId: '7', orderId: '101' }))
        .rejects.toMatchObject({ statusCode: 409 });

      expect(Payment.create).not.toHaveBeenCalled();
      expect(User.findByPk).not.toHaveBeenCalled();
      expect(Payment.findOne).toHaveBeenCalledWith(expect.objectContaining({
        where: expect.objectContaining({
          order_id: '101',
          provider: 'PAYSTACK',
          status: ['INITIATING', 'INITIATION_UNKNOWN', 'PENDING']
        })
      }));
    }
  );

  test('reuses the existing Paystack authorization URL for a pending payment', async () => {
    Payment.findOne.mockResolvedValue({
      id: '502',
      status: 'PENDING',
      provider_reference: 'OBC-101-existing',
      amount_minor: 250000,
      currency_code: 'NGN',
      raw_response: {
        authorization_url: 'https://checkout.paystack.com/example',
        access_code: 'access-example'
      }
    });

    const result = await initializePayment({ userId: '7', orderId: '101' });

    expect(result).toEqual(expect.objectContaining({
      payment_id: '502',
      reference: 'OBC-101-existing',
      authorization_url: 'https://checkout.paystack.com/example'
    }));
    expect(Payment.create).not.toHaveBeenCalled();
    expect(sequelize.transaction).toHaveBeenCalled();
  });
});
