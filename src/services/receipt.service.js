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
  const ops = [];
  const navy = '0.04 0.13 0.29';
  const gold = '0.77 0.64 0.42';
  const text = (value,x,y,size=9,bold=false,color='0.12 0.15 0.20') => {
    const safe = String(value ?? '').normalize('NFKD').replace(/[^\x20-\x7E]/g,'')
      .replace(/\\/g,'\\\\').replace(/\(/g,'\\(').replace(/\)/g,'\\)').slice(0,105);
    ops.push('BT /'+(bold?'F2':'F1')+' '+size+' Tf '+color+' rg 1 0 0 1 '+x+' '+y+' Tm ('+safe+') Tj ET');
  };
  const rect = (x,y,w,h,color) => ops.push(color+' rg '+x+' '+y+' '+w+' '+h+' re f');
  const rule = (x1,y1,x2,y2,color=navy,width=0.7) => ops.push(color+' RG '+width+' w '+x1+' '+y1+' m '+x2+' '+y2+' l S');
  const wrap = (s,max=85) => {
    const words=String(s||'').split(/\s+/), rows=[]; let row='';
    for(const word of words){if((row+' '+word).trim().length>max){if(row)rows.push(row);row=word;}else row=(row+' '+word).trim();}
    if(row)rows.push(row); return rows;
  };

  // Branded letterhead, navy-and-gold styling, with a line-art interpretation of the supplied mark.
  rect(0,824,595,18,navy);
  text('OFFICIALBAMCLOTHINGS',38,792,19,true,navy);
  text('ONLINE AND OFFLINE STORE',39,777,8,false,'0.48 0.51 0.56');
  ops.push('0.66 0.67 0.69 RG 2.2 w 480 777 m 485 798 505 804 519 800 c 535 796 542 785 540 772 c 537 758 523 752 509 756 c 494 760 485 768 480 777 c S');
  ops.push('0.66 0.67 0.69 RG 2.2 w 475 784 m 542 784 l 548 780 543 775 535 775 l 477 775 469 779 475 784 c S');
  text('INVOICE',430,790,17,true,navy);
  text('PAYMENT RECEIPT',430,775,7,true,gold);
  rule(38,758,557,758,gold,1.4);

  // The source lines contain the verified business, order, payment, customer and item data.
  let y=738;
  text(lines[0],38,y,10,true,navy); y-=15;
  text(lines[1],38,y,8); y-=13;
  wrap(lines[2],58).slice(0,2).forEach(s=>{text(s,38,y,8);y-=11;});
  const meta=lines.slice(4,9);
  text('Order / invoice details',365,738,8,true,navy);
  meta.forEach((s,i)=>text(s,365,723-i*14,7.2,i===4,'0.15 0.18 0.23'));

  rect(38,653,519,17,navy);
  text('BILLED TO',46,658,8,true,'1 1 1');
  text(lines[11]||'Customer',42,636,9,true);
  let by=622;
  lines.slice(12,15).filter(Boolean).forEach(s=>{wrap(s,94).slice(0,2).forEach(t=>{text(t,42,by,8);by-=11;});});

  const itemStart=lines.indexOf('ITEMS');
  const itemLines=lines.slice(itemStart+2).filter(s=>s.includes('|'));
  const tableTop=Math.min(by-10,570);
  rect(38,tableTop-18,519,20,navy);
  text('DESCRIPTION',45,tableTop-11,8,true,'1 1 1');
  text('UNIT COST',340,tableTop-11,8,true,'1 1 1');
  text('QTY',430,tableTop-11,8,true,'1 1 1');
  text('AMOUNT',485,tableTop-11,8,true,'1 1 1');
  let iy=tableTop-36;
  itemLines.forEach((row,i)=>{
    const parts=row.split('|').map(v=>v.trim());
    if(i%2===0)rect(38,iy-6,519,22,'0.95 0.96 0.97');
    text(parts[0]||'',45,iy,7.2);
    text(parts[2]||'',340,iy,7.2);
    text(parts[1]||'',435,iy,8);
    text(parts[3]||'',485,iy,7.2);
    iy-=24;
  });
  rule(38,iy+7,557,iy+7,'0.82 0.84 0.87',0.6);

  const totals=lines.filter(s=>/^(Subtotal|Shipping|Discount|TOTAL PAID):/.test(s));
  const noteY=Math.max(iy-25,260);
  rect(38,noteY-19,320,17,navy);
  text('SPECIAL NOTES AND INSTRUCTIONS',45,noteY-13,7.5,true,'1 1 1');
  [
    'Thank you for your purchase. This document confirms successful payment',
    'for the order listed above. Please retain this invoice for your records.',
    'Contact OfficialBamClothings for assistance with your order.'
  ].forEach((s,i)=>text(s,42,noteY-37-i*13,7.2));
  let ty=noteY-4;
  totals.forEach((s,i)=>{
    const p=s.indexOf(':'); const label=s.slice(0,p); const value=s.slice(p+1).trim();
    if(label==='TOTAL PAID') rule(380,ty+10,557,ty+10,gold,1);
    text(label,380,ty,label==='TOTAL PAID'?10:8,true,label==='TOTAL PAID'?navy:'0.12 0.15 0.20');
    text(value,470,ty,label==='TOTAL PAID'?10:8,true,label==='TOTAL PAID'?navy:'0.12 0.15 0.20');
    ty-=20;
  });
  ops.push('0.02 0.48 0.25 RG 2 w 462 300 62 62 re S');
  ops.push('0.02 0.48 0.25 RG 1 w 467 305 52 52 re S');
  text('PAID',475,326,13,true,'0.02 0.48 0.25');
  text('VERIFIED',473,314,6,true,'0.02 0.48 0.25');
  rule(38,105,557,105,gold,0.8);
  text('THANK YOU FOR YOUR BUSINESS!',38,85,11,true,navy);
  text('OfficialBamClothings Limited | Premium fashion. Built for a global audience.',38,69,7.2);
  text('This receipt is generated electronically and does not require a signature.',38,56,7);

  const stream=ops.join('\n');
  const objects=[
    null,'<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>',
    '<< /Length '+Buffer.byteLength(stream,'ascii')+' >>\nstream\n'+stream+'\nendstream'
  ];
  let pdf='%PDF-1.4\n'; const offsets=[0];
  for(let i=1;i<objects.length;i++){offsets[i]=Buffer.byteLength(pdf,'ascii');pdf+=i+' 0 obj\n'+objects[i]+'\nendobj\n';}
  const xref=Buffer.byteLength(pdf,'ascii');
  pdf+='xref\n0 '+objects.length+'\n0000000000 65535 f \n';
  for(let i=1;i<objects.length;i++)pdf+=String(offsets[i]).padStart(10,'0')+' 00000 n \n';
  pdf+='trailer\n<< /Size '+objects.length+' /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF';
  return Buffer.from(pdf,'ascii');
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
