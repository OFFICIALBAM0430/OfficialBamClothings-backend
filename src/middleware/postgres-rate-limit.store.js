'use strict';

const crypto = require('crypto');
const { QueryTypes } = require('sequelize');
const { sequelize } = require('../config/database');

class PostgresRateLimitStore {
  constructor(prefix = 'api') {
    this.prefix = String(prefix).slice(0, 40);
    this.windowMs = 15 * 60 * 1000;
    this.secret = process.env.RATE_LIMIT_KEY_SECRET || process.env.JWT_ACCESS_SECRET;
    if (!this.secret) throw new Error('RATE_LIMIT_KEY_SECRET or JWT_ACCESS_SECRET is required for the PostgreSQL rate-limit store.');
    this.cleanupCounter = 0;
  }

  init(options) {
    this.windowMs = Number(options.windowMs) || this.windowMs;
  }

  keyFor(key) {
    return crypto.createHmac('sha256', this.secret)
      .update(this.prefix + ':' + String(key))
      .digest('hex');
  }

  async increment(key) {
    const hashedKey = this.keyFor(key);
    const rows = await sequelize.query(
      `INSERT INTO api_rate_limit_counters (key_hash, hits, reset_at)
       VALUES (:keyHash, 1, NOW() + (:windowMs * INTERVAL '1 millisecond'))
       ON CONFLICT (key_hash) DO UPDATE SET
         hits = CASE
           WHEN api_rate_limit_counters.reset_at <= NOW() THEN 1
           ELSE api_rate_limit_counters.hits + 1
         END,
         reset_at = CASE
           WHEN api_rate_limit_counters.reset_at <= NOW()
             THEN NOW() + (:windowMs * INTERVAL '1 millisecond')
           ELSE api_rate_limit_counters.reset_at
         END
       RETURNING hits, reset_at`,
      { replacements: { keyHash: hashedKey, windowMs: this.windowMs }, type: QueryTypes.SELECT }
    );
    this.cleanupCounter += 1;
    if (this.cleanupCounter >= 500) {
      this.cleanupCounter = 0;
      void sequelize.query('DELETE FROM api_rate_limit_counters WHERE reset_at < NOW() - INTERVAL \'1 day\'')
        .catch((error) => console.error('Rate-limit counter cleanup failed:', error.name));
    }
    const row = rows[0];
    return {
      totalHits: Number(row.hits),
      resetTime: new Date(row.reset_at)
    };
  }

  async decrement(key) {
    await sequelize.query(
      'UPDATE api_rate_limit_counters SET hits = GREATEST(hits - 1, 0) WHERE key_hash = :keyHash',
      { replacements: { keyHash: this.keyFor(key) } }
    );
  }

  async resetKey(key) {
    await sequelize.query(
      'DELETE FROM api_rate_limit_counters WHERE key_hash = :keyHash',
      { replacements: { keyHash: this.keyFor(key) } }
    );
  }

  async shutdown() {}
}

module.exports = PostgresRateLimitStore;
