'use strict';

const { parseTrustProxy } = require('../config/trust-proxy');

describe('trusted proxy configuration parsing', () => {
  test('parses numeric hop counts as numbers', () => {
    expect(parseTrustProxy('1')).toBe(1);
    expect(parseTrustProxy('0')).toBe(0);
  });

  test('parses explicit trusted proxy lists', () => {
    expect(parseTrustProxy('127.0.0.1, 10.0.0.0/8')).toEqual(['127.0.0.1', '10.0.0.0/8']);
  });

  test('does not enable proxy trust when unset', () => {
    expect(parseTrustProxy(undefined)).toBe(false);
    expect(parseTrustProxy('')).toBe(false);
  });
});
