'use strict';

const { createReceiptPdf } = require('../services/receipt.service');

const downloadCustomerReceipt = async (req, res, next) => {
  try {
    const receipt = await createReceiptPdf({ orderId: req.params.orderId, userId: req.user.id });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${receipt.filename.replace(/["\\r\\n]/g, '')}"`);
    res.setHeader('Content-Length', receipt.buffer.length);
    return res.status(200).send(receipt.buffer);
  } catch (error) { return next(error); }
};

module.exports = { downloadCustomerReceipt };
