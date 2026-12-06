'use strict';

jest.mock('../config/database', () => ({
  sequelize: { query: jest.fn().mockResolvedValue([{ hits: 1, reset_at: '2026-12-06T12:15:00.000Z' }]) }
}));

const crypto = require('crypto');
const { sequelize } = require('../config/database');
const Store = require('../middleware/postgres-rate-limit.store');

describe('PostgreSQL shared rate-limit store', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    process.env.RATE_LIMIT_KEY_SECRET = 'test-rate-limit-secret';
  });

  afterAll(() => {
    delete process.env.RATE_LIMIT_KEY_SECRET;
  });

  test('stores an HMAC of the client key rather than the raw IP address', async () => {
    const store = new Store('login');
    store.init({ windowMs: 60000 });
    const result = await store.increment('203.0.113.9');
    const expected = crypto.createHmac('sha256', 'test-rate-limit-secret')
      .update('login:203.0.113.9').digest('hex');
    expect(sequelize.query).toHaveBeenCalledWith(expect.stringContaining('INSERT INTO api_rate_limit_counters'), expect.objectContaining({
      replacements: { keyHash: expected, windowMs: 60000 },
      type: expect.anything()
    }));
    expect(result.totalHits).toBe(1);
    expect(result.resetTime).toBeInstanceOf(Date);
    expect(JSON.stringify(sequelize.query.mock.calls[0])).not.toContain('203.0.113.9');
  });

  test('isolates counters for separate limiter groups', async () => {
    const login = new Store('login');
    const api = new Store('api');
    expect(login.keyFor('client')).not.toBe(api.keyFor('client'));
  });
});
