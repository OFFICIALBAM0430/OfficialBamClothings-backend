'use strict';

jest.mock('../services/financial-reconciliation.service', () => ({}));
jest.mock('../services/financial-audit.service', () => ({ recordFinancialAudit: jest.fn().mockResolvedValue(true) }));
jest.mock('../services/financial-audit-outbox.service', () => ({}));
jest.mock('../services/notification-outbox.service', () => ({}));
jest.mock('../services/email-notification-outbox.service', () => ({}));
jest.mock('../services/webhook-inbox.service', () => ({}));
jest.mock('../services/financial-audit-export.service', () => ({ retryFailedFinancialAuditExport: jest.fn() }));
jest.mock('../services/paystack.service', () => ({ verifyAndRecordPayment: jest.fn() }));

const audit = require('../services/financial-audit.service');
const paystack = require('../services/paystack.service');
const auditExport = require('../services/financial-audit-export.service');
const controller = require('../controllers/financial-reconciliation.controller');

const response = () => {
  const res = { status: jest.fn(), json: jest.fn() };
  res.status.mockReturnValue(res);
  return res;
};

describe('finance payment reconciliation controller', () => {
  beforeEach(() => jest.clearAllMocks());

  test('requeues a failed archive event and records the retry in financial audit', async () => {
    const data = { audit_log_id: '42', status: 'PENDING' };
    auditExport.retryFailedFinancialAuditExport.mockResolvedValue(data);
    const req = { params: { auditLogId: '42' }, user: { id: 7 } };
    const res = response();
    await controller.retryAuditExport(req, res, jest.fn());
    expect(auditExport.retryFailedFinancialAuditExport).toHaveBeenCalledWith({ auditLogId: '42' });
    expect(audit.recordFinancialAudit).toHaveBeenCalledWith(expect.objectContaining({
      req, action: 'FINANCIAL_AUDIT_EXPORT_RETRY', entityType: 'FINANCIAL_AUDIT_EXPORT',
      entityId: '42', outcome: 'SUCCESS'
    }));
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({ success: true, data });
  });

  test('rejects malformed provider references before contacting Paystack', async () => {
    const res = response();
    await controller.reconcilePayment({ params: { reference: '../private' }, user: { id: 1 } }, res, jest.fn());
    expect(res.status).toHaveBeenCalledWith(400);
    expect(paystack.verifyAndRecordPayment).not.toHaveBeenCalled();
  });

  test('verifies the existing payment reference and writes a financial audit event', async () => {
    const data = { paid: true, status: 'SUCCESS', reference: 'OBC-42-existing' };
    paystack.verifyAndRecordPayment.mockResolvedValue(data);
    const req = { params: { reference: 'OBC-42-existing' }, user: { id: 7 }, ip: '127.0.0.1', get: () => 'test' };
    const res = response();
    await controller.reconcilePayment(req, res, jest.fn());
    expect(paystack.verifyAndRecordPayment).toHaveBeenCalledWith({ reference: 'OBC-42-existing' });
    expect(audit.recordFinancialAudit).toHaveBeenCalledWith(expect.objectContaining({
      req, action: 'PAYMENT_PROVIDER_RECONCILIATION', entityType: 'PAYMENT',
      entityId: 'OBC-42-existing', outcome: 'SUCCESS'
    }));
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({ success: true, data });
  });

  test('audits an unsuccessful provider reconciliation without exposing provider errors', async () => {
    paystack.verifyAndRecordPayment.mockRejectedValue(new Error('provider timeout'));
    const req = { params: { reference: 'OBC-42-existing' }, user: { id: 7 } };
    const next = jest.fn();
    await controller.reconcilePayment(req, response(), next);
    expect(audit.recordFinancialAudit).toHaveBeenCalledWith(expect.objectContaining({
      action: 'PAYMENT_PROVIDER_RECONCILIATION', outcome: 'FAILED',
      metadata: { reason_code: 'Error' }
    }));
    expect(next).toHaveBeenCalledWith(expect.objectContaining({ message: 'provider timeout' }));
  });
});
