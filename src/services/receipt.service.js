'use strict';

const PDFDocument = require('pdfkit');
const { Order, OrderItem, Payment, User } = require('../models');

const BUSINESS = {
  name: 'OfficialBamClothings Limited',
  cac: 'RC: 7008924',
  address: '3, Abiodun Shobayo Street, Kogi-Ejigun, Aiyetoro, Ogun State, Nigeria'
};

const money = (minor, currency) => {
  const amount = Number(minor);
  if (!Number.isSafeInteger(amount) || amount < 0) throw new Error('Invalid order amount.');
  return new Intl.NumberFormat('en-NG', { style: 'currency', currency, minimumFractionDigits: 2 }).format(amount / 100);
};

const createReceiptPdf = async ({ orderId, userId = null }) => {
  const order = await Order.findByPk(orderId, {
    include: [
      { model: OrderItem, as: 'items' },
      { model: Payment, as: 'payments' },
      { model: User, as: 'customer', attributes: ['id', 'first_name', 'last_name', 'email', 'phone'] }
    ],
    order: [[{ model: Payment, as: 'payments' }, 'verified_at', 'DESC']]
  });
  if (!order || (userId && String(order.user_id) !== String(userId))) {
    const error = new Error('Order not found.');
    error.statusCode = 404;
    throw error;
  }
  const successfulPayment = (order.payments || []).find((payment) =>
    payment.status === 'SUCCESS' && Number(payment.amount_minor) === Number(order.total_minor));
  if (order.payment_status !== 'PAID' || !successfulPayment) {
    const error = new Error('A receipt is available only after successful payment verification.');
    error.statusCode = 409;
    throw error;
  }

  const doc = new PDFDocument({ size: 'A4', margin: 48, info: {
    Title: `Receipt ${order.order_number}`,
    Author: BUSINESS.name,
    Subject: 'Payment receipt'
  }});
  const chunks = [];
  const bufferPromise = new Promise((resolve, reject) => {
    doc.on('data', chunk => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });

  const navy = '#101F3D';
  const muted = '#64748b';
  const customer = order.customer || {};
  const address = order.shipping_address || {};
  const customerName = [customer.first_name, customer.last_name].filter(Boolean).join(' ') || address.recipient_name || 'Customer';

  doc.fillColor(navy).font('Helvetica-Bold').fontSize(20).text(BUSINESS.name);
  doc.font('Helvetica').fontSize(9).fillColor(muted).text(BUSINESS.cac);
  doc.text(BUSINESS.address, { width: 490 });
  doc.moveDown(1.2);
  doc.fillColor(navy).font('Helvetica-Bold').fontSize(18).text('PAYMENT RECEIPT');
  doc.moveDown(0.4);
  doc.font('Helvetica').fontSize(10).fillColor('#111827');
  doc.text(`Order number: ${order.order_number}`);
  doc.text(`Receipt date: ${new Date(successfulPayment.verified_at || successfulPayment.createdAt).toLocaleString('en-NG')}`);
  doc.text(`Payment reference: ${successfulPayment.provider_reference || '—'}`);
  doc.text('Payment status: PAID');
  doc.moveDown();
  doc.font('Helvetica-Bold').fillColor(navy).text('BILLED TO');
  doc.font('Helvetica').fillColor('#111827').text(customerName);
  if (customer.email) doc.text(customer.email);
  if (customer.phone || address.phone) doc.text(customer.phone || address.phone);
  doc.text([
    address.address_line_1, address.address_line_2, address.city,
    address.state, address.postal_code, address.country
  ].filter(Boolean).join(', '), { width: 490 });
  doc.moveDown();

  const x0 = 48, x1 = 315, x2 = 385, x3 = 470, x4 = 548;
  let y = doc.y + 6;
  doc.rect(x0, y, 500, 24).fill(navy);
  doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(9);
  doc.text('ITEM', x0 + 8, y + 8, { width: 250 });
  doc.text('QTY', x1, y + 8, { width: 45, align: 'right' });
  doc.text('UNIT', x2 - 20, y + 8, { width: 75, align: 'right' });
  doc.text('TOTAL', x4 - 72, y + 8, { width: 64, align: 'right' });
  y += 24;
  doc.fillColor('#111827').font('Helvetica').fontSize(9);
  for (const item of (order.items || [])) {
    const description = [item.product_name_snapshot, item.size_snapshot, item.color_snapshot].filter(Boolean).join(' / ');
    const height = Math.max(25, doc.heightOfString(description, { width: 250 }) + 12);
    if (y + height > 700) { doc.addPage(); y = 48; }
    doc.text(description, x0 + 8, y + 7, { width: 250 });
    doc.text(String(item.quantity), x1, y + 7, { width: 45, align: 'right' });
    doc.text(money(Number(item.unit_price_minor), order.currency_code), x2 - 20, y + 7, { width: 75, align: 'right' });
    doc.text(money(Number(item.line_total_minor), order.currency_code), x4 - 72, y + 7, { width: 64, align: 'right' });
    doc.moveTo(x0, y + height).lineTo(x0 + 500, y + height).strokeColor('#e2e8f0').stroke();
    y += height;
  }
  y += 14;
  const totals = [
    ['Subtotal', order.subtotal_minor],
    ['Shipping', order.shipping_minor],
    ['Discount', -Number(order.discount_minor || 0)]
  ];
  for (const [label, amount] of totals) {
    doc.font('Helvetica').fillColor(muted).text(label, 340, y, { width: 100, align: 'right' });
    doc.fillColor('#111827').text(amount < 0 ? `-${money(Math.abs(amount), order.currency_code)}` : money(amount, order.currency_code), 445, y, { width: 103, align: 'right' });
    y += 18;
  }
  doc.moveTo(340, y).lineTo(548, y).strokeColor(navy).stroke();
  y += 8;
  doc.font('Helvetica-Bold').fontSize(12).fillColor(navy).text('TOTAL PAID', 340, y, { width: 100, align: 'right' });
  doc.text(money(Number(order.total_minor), order.currency_code), 445, y, { width: 103, align: 'right' });
  doc.moveDown(4);
  doc.font('Helvetica').fontSize(9).fillColor(muted).text('Thank you for shopping with OfficialBamClothings.', { align: 'center' });
  doc.text('This receipt confirms payment received. Please retain it for your records.', { align: 'center' });
  doc.end();

  return { buffer: await bufferPromise, filename: `OfficialBamClothings-Receipt-${order.order_number}.pdf` };
};

module.exports = { createReceiptPdf };
