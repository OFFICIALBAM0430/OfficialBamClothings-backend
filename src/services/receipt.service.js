'use strict';

const { Order, OrderItem, Payment, User } = require('../models');

const BUSINESS = {
  name: 'OfficialBamClothings Limited',
  cac: 'RC: 7008924',
  address: '3, Abiodun Shobayo Street, Kogi-Ejigun, Ayetoro, Ogun State, Nigeria'
};

const money = (minor, currency) => {
  const amount = Number(minor);
  if (!Number.isSafeInteger(amount) || amount < 0) throw new Error('Invalid order amount.');
  return `${currency} ${(amount / 100).toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};

const pdfEscape = (value) => {
  const printable = Array.from(String(value ?? '').normalize('NFKD'))
    .filter((character) => {
      const code = character.charCodeAt(0);
      return code >= 32 && code <= 126;
    })
    .join('');
  return printable.replaceAll('\\', '\\\\').replaceAll('(', '\\(').replaceAll(')', '\\)').slice(0, 110);
};

const buildPdf = (lines) => {
  const pageLines = [];
  for (let i = 0; i < lines.length; i += 48) pageLines.push(lines.slice(i, i + 48));
  if (!pageLines.length) pageLines.push([]);
  const objects = [];
  objects[1] = '<< /Type /Catalog /Pages 2 0 R >>';
  objects[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>';
  const pageRefs = [];
  pageLines.forEach((rows, index) => {
    const pageId = 4 + index * 2;
    const contentId = pageId + 1;
    pageRefs.push(`${pageId} 0 R`);
    const commands = ['BT'];
    rows.forEach((line, row) => {
      const fontSize = row === 0 ? 16 : 9;
      const y = 790 - row * 15;
      commands.push(`/F1 ${fontSize} Tf 1 0 0 1 50 ${y} Tm (${pdfEscape(line)}) Tj`);
    });
    commands.push('ET');
    const stream = commands.join('\n');
    objects[contentId] = `<< /Length ${Buffer.byteLength(stream, 'ascii')} >>\nstream\n${stream}\nendstream`;
    objects[pageId] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents ${contentId} 0 R >>`;
  });
  objects[2] = `<< /Type /Pages /Kids [${pageRefs.join(' ')}] /Count ${pageRefs.length} >>`;
  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  for (let id = 1; id < objects.length; id++) {
    offsets[id] = Buffer.byteLength(pdf, 'ascii');
    pdf += `${id} 0 obj\n${objects[id]}\nendobj\n`;
  }
  const xrefOffset = Buffer.byteLength(pdf, 'ascii');
  pdf += `xref\n0 ${objects.length}\n0000000000 65535 f \n`;
  for (let id = 1; id < objects.length; id++) pdf += `${String(offsets[id]).padStart(10, '0')} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objects.length} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;
  return Buffer.from(pdf, 'ascii');
};

const createReceiptPdf = async ({ orderId, userId = null }) => {
  const order = await Order.findByPk(orderId, {
    include: [
      { model: OrderItem, as: 'items' },
      { model: Payment, as: 'payments' },
      { model: User, as: 'customer', attributes: ['id', 'first_name', 'last_name', 'email', 'phone'] }
    ]
  });
  if (!order || (userId && String(order.user_id) !== String(userId))) {
    const error = new Error('Order not found.');
    error.statusCode = 404;
    throw error;
  }
  const payment = (order.payments || []).find((item) =>
    item.status === 'SUCCESS' && Number(item.amount_minor) === Number(order.total_minor));
  if (order.payment_status !== 'PAID' || !payment) {
    const error = new Error('A receipt is available only after successful payment verification.');
    error.statusCode = 409;
    throw error;
  }
  const customer = order.customer || {};
  const address = order.shipping_address || {};
  const lines = [
    BUSINESS.name,
    BUSINESS.cac,
    BUSINESS.address,
    '',
    'PAYMENT RECEIPT',
    `Order number: ${order.order_number}`,
    `Receipt date: ${new Date(payment.verified_at || payment.createdAt).toLocaleString('en-NG')}`,
    `Payment reference: ${payment.provider_reference || '—'}`,
    'Payment status: PAID',
    '',
    'BILLED TO',
    [customer.first_name, customer.last_name].filter(Boolean).join(' ') || address.recipient_name || 'Customer',
    customer.email || '',
    customer.phone || address.phone || '',
    [address.address_line_1, address.address_line_2, address.city, address.state, address.postal_code, address.country].filter(Boolean).join(', '),
    '',
    'ITEMS',
    'Product | Qty | Unit price | Line total',
    ...(order.items || []).map((item) => `${item.product_name_snapshot} ${item.size_snapshot || ''} ${item.color_snapshot || ''} | ${item.quantity} | ${money(Number(item.unit_price_minor), order.currency_code)} | ${money(Number(item.line_total_minor), order.currency_code)}`),
    '',
    `Subtotal: ${money(Number(order.subtotal_minor), order.currency_code)}`,
    `Shipping: ${money(Number(order.shipping_minor), order.currency_code)}`,
    `Discount: -${money(Number(order.discount_minor || 0), order.currency_code)}`,
    `TOTAL PAID: ${money(Number(order.total_minor), order.currency_code)}`,
    '',
    'Thank you for shopping with OfficialBamClothings.',
    'This receipt confirms payment received. Please retain it for your records.'
  ];
  return {
    buffer: buildPdf(lines),
    filename: `OfficialBamClothings-Receipt-${order.order_number}.pdf`
  };
};

module.exports = { createReceiptPdf };
