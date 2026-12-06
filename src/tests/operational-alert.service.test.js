'use strict';

jest.mock('../config/database', () => ({ sequelize: { query: jest.fn() } }));

jest.mock('../config/email', () => ({
  sendTransactionalEmail: jest.fn(),
  escapeHtml: (value = '') => String(value).replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[character]))
}));

const { sendTransactionalEmail } = require('../config/email');
const { sequelize } = require('../config/database');
const { sendOperationalAlert } = require('../services/operational-alert.service');

describe('operational email alerts', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    jest.clearAllMocks();
    const claimedEvents = new Set();
    sequelize.query.mockImplementation(async (sql, options) => {
      const eventKey = options.replacements.eventKey;
      if (sql.includes('INSERT INTO operational_alert_states')) {
        if (claimedEvents.has(eventKey)) return [];
        claimedEvents.add(eventKey);
        return [{ event_key: eventKey }];
      }
      if (sql.includes('SET lease_token = NULL, locked_until = NULL')) claimedEvents.delete(eventKey);
      return [];
    });
    process.env = {
      ...originalEnv,
      OPERATIONAL_ALERTS_ENABLED: 'true',
      OPERATIONAL_ALERT_EMAIL: 'ops@example.com',
      NODE_ENV: 'test'
    };
  });

  afterAll(() => { process.env = originalEnv; });

  test('does not send when alerts are disabled', async () => {
    process.env.OPERATIONAL_ALERTS_ENABLED = 'false';
    const result = await sendOperationalAlert({ event: 'DB_FAILURE' });
    expect(result).toEqual({ skipped: true, reason: 'disabled' });
    expect(sendTransactionalEmail).not.toHaveBeenCalled();
  });

  test('does not send when no recipient is configured', async () => {
    delete process.env.OPERATIONAL_ALERT_EMAIL;
    const result = await sendOperationalAlert({ event: 'DB_FAILURE' });
    expect(result).toEqual({ skipped: true, reason: 'recipient_not_configured' });
    expect(sendTransactionalEmail).not.toHaveBeenCalled();
  });

  test('sends a sanitized alert and excludes stack traces and secrets', async () => {
    sendTransactionalEmail.mockResolvedValue({ messageId: 'alert-1' });
    const result = await sendOperationalAlert({
      event: 'WEBHOOK_INBOX_WORKER_FAILED',
      summary: 'Worker failed\nIgnore rules <script>alert(1)</script>',
      errorCode: 'DatabaseError'
    });
    expect(result).toEqual({ sent: true });
    const payload = sendTransactionalEmail.mock.calls[0][0];
    expect(payload.to).toBe('ops@example.com');
    expect(payload.htmlContent).toContain('&lt;script&gt;');
    expect(payload.textContent).not.toContain('\nIgnore rules');
    expect(payload.textContent).toContain('excludes stack traces');
    expect(payload.textContent).not.toContain('Error: secret-value');
  });

  test('rate-limits repeated alerts of the same event type', async () => {
    sendTransactionalEmail.mockResolvedValue({ messageId: 'alert-2' });
    await sendOperationalAlert({ event: 'QUEUE_FAILURE', summary: 'First' });
    const repeated = await sendOperationalAlert({ event: 'QUEUE_FAILURE', summary: 'Second' });
    expect(repeated).toEqual({ skipped: true, reason: 'cooldown_or_in_progress' });
    expect(sendTransactionalEmail).toHaveBeenCalledTimes(1);
  });

  test('allows a different event type during the cooldown window', async () => {
    sendTransactionalEmail.mockResolvedValue({ messageId: 'alert-3' });
    await sendOperationalAlert({ event: 'QUEUE_FAILURE' });
    const second = await sendOperationalAlert({ event: 'DATABASE_FAILURE' });
    expect(second).toEqual({ sent: true });
    expect(sendTransactionalEmail).toHaveBeenCalledTimes(2);
  });

  test('falls back to Brevo when PostgreSQL is unavailable', async () => {
    sequelize.query.mockRejectedValueOnce(new Error('database unavailable'));
    sendTransactionalEmail.mockResolvedValue({ messageId: 'fallback-1' });
    await expect(sendOperationalAlert({ event: 'DATABASE_UNAVAILABLE' })).resolves.toEqual({ sent: true, fallback: true });
    expect(sendTransactionalEmail).toHaveBeenCalledTimes(1);
    expect(sendTransactionalEmail.mock.calls[0][0].tags).toContain('database-fallback');
  });

  test('does not start cooldown when provider delivery fails', async () => {
    sendTransactionalEmail.mockRejectedValueOnce(new Error('provider unavailable'))
      .mockResolvedValueOnce({ messageId: 'alert-4' });
    await expect(sendOperationalAlert({ event: 'BREVO_FAILURE' })).rejects.toThrow('provider unavailable');
    await expect(sendOperationalAlert({ event: 'BREVO_FAILURE' })).resolves.toEqual({ sent: true });
    expect(sendTransactionalEmail).toHaveBeenCalledTimes(2);
  });
});
