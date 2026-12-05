const service = require('../services/refund.service');
const { recordFinancialAudit } = require('../services/financial-audit.service');

const requestRefund = async (req, res, next) => {
  try {
    const refund = await service.requestRefund({
      orderId: req.validatedParams.orderId,
      amountMinor: req.body.amount_minor,
      reason: req.body.reason,
      adminUserId: req.user.id
    });
    await recordFinancialAudit({ req, action: 'REFUND_REQUESTED', entityType: 'REFUND', entityId: refund.id, metadata: { status: refund.status, amount_minor: refund.amount_minor, currency_code: refund.currency_code } });
    return res.status(202).json({
      success: true,
      message: 'Refund request submitted to Paystack. The refund is not complete until Paystack confirms it as processed.',
      data: refund
    });
  } catch (error) {
    await recordFinancialAudit({ req, action: 'REFUND_REQUEST_FAILED', entityType: 'ORDER', entityId: req.validatedParams.orderId, outcome: 'FAILURE', metadata: { reason_code: Number.isInteger(error.statusCode) ? `HTTP_${error.statusCode}` : 'INTERNAL_ERROR' } });
    return next(error);
  }
};

const listOrderRefunds = async (req, res, next) => {
  try {
    const refunds = await service.listOrderRefunds({
      orderId: req.validatedParams.orderId,
      userId: req.user.id,
      isAdmin: ['ADMIN', 'SUPER_ADMIN'].includes(req.user.role)
    });
    return res.status(200).json({ success: true, data: refunds });
  } catch (error) { return next(error); }
};

const reconcile = async (req, res, next) => {
  try {
    const result = await service.reconcileRefundAsAdmin({
      refundId: req.validatedParams.refundId,
      adminUserId: req.user.id
    });
    await recordFinancialAudit({ req, action: 'REFUND_RECONCILED', entityType: 'REFUND', entityId: req.validatedParams.refundId, metadata: { status: result.status, provider_status: result.provider_status } });
    return res.status(200).json({ success: true, data: result });
  } catch (error) {
    await recordFinancialAudit({ req, action: 'REFUND_RECONCILIATION_FAILED', entityType: 'REFUND', entityId: req.validatedParams.refundId, outcome: 'FAILURE', metadata: { reason_code: Number.isInteger(error.statusCode) ? `HTTP_${error.statusCode}` : 'INTERNAL_ERROR' } });
    return next(error);
  }
};

const listAdminExceptions = async (req, res, next) => {
  try {
    const result = await service.listAdminRefundExceptions(req.adminQuery);
    return res.status(200).json({ success: true, data: result });
  } catch (error) { return next(error); }
};


const retryWithCustomerDetails = async (req, res, next) => {
  try {
    const result = await service.retryRefundWithCustomerDetails({
      refundId: req.validatedParams.refundId,
      adminUserId: req.user.id,
      accountDetails: req.body.refund_account_details
    });
    await recordFinancialAudit({ req, action: 'REFUND_RETRY_SUBMITTED', entityType: 'REFUND', entityId: req.validatedParams.refundId, metadata: { status: result.status, provider_status: result.provider_status } });
    return res.status(202).json({
      success: true,
      message: 'Paystack accepted the refund retry. The refund remains pending until Paystack confirms it as processed.',
      data: result
    });
  } catch (error) {
    await recordFinancialAudit({ req, action: 'REFUND_RETRY_FAILED', entityType: 'REFUND', entityId: req.validatedParams.refundId, outcome: 'FAILURE', metadata: { reason_code: Number.isInteger(error.statusCode) ? `HTTP_${error.statusCode}` : 'INTERNAL_ERROR' } });
    return next(error);
  }
};

const listReconciliationEvents = async (req, res, next) => {
  try {
    const events = await service.listRefundReconciliationEvents({
      refundId: req.validatedParams.refundId,
      limit: req.adminQuery.limit
    });
    return res.status(200).json({ success: true, data: events });
  } catch (error) { return next(error); }
};

module.exports = { requestRefund, listOrderRefunds, reconcile, listAdminExceptions, retryWithCustomerDetails, listReconciliationEvents };
