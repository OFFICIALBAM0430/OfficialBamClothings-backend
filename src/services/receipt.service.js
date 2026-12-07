'use strict';

const { Order, OrderItem, Payment, User } = require('../models');

const BUSINESS = {
  name: 'OfficialBamClothings Limited',
  cac: 'RC: 7008924',
  phone: '07062887965, 07055008003',
  email: 'balogunmoses98@gmail.com',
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

const fs = require('node:fs');
const path = require('node:path');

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

  // Match the supplied invoice: business letterhead on the left, invoice details on the right.
  rect(0,824,595,18,navy);
  text(BUSINESS.name.toUpperCase(),38,792,15,true,navy);
  text(BUSINESS.address,38,775,7.2);
  text('Phone: '+BUSINESS.phone,38,762,7.2);
  text('Email: '+BUSINESS.email,38,749,7.2,'0.12 0.15 0.20');
  text(BUSINESS.cac,38,736,7.2);
  text('Invoice',375,792,16,true,navy);
  text('Order: '+lines[5].replace('Order number: ',''),375,770,8);
  text(lines[6],375,755,7.2);
  text(lines[7],375,742,7.2);
  text('Payment status: PAID',375,729,7.5,true,'0.02 0.48 0.25');
  const logoBytes = Buffer.from(fs.readFileSync(path.join(__dirname,'../assets/officialbam-logo.jpg.base64'),'utf8').trim(),'base64');
  // Keep the header clear; the raster logo is temporarily omitted until its original proportions are embedded correctly.
  text('OFFICIALBAMCLOTHINGS', 445, 780, 6.5, true, navy);
  rule(38,718,557,718,gold,1.2);

  rect(0,686,245,16,navy);
  text('Billed to',7,691,8,true,'1 1 1');
  text(lines[11]||'Customer',7,670,9,true);
  let billY=656;
  lines.slice(12,15).filter(Boolean).forEach(s=>wrap(s,55).slice(0,2).forEach(t=>{text(t,7,billY,7.5);billY-=11;}));

  const itemStart=lines.indexOf('ITEMS');
  const itemLines=lines.slice(itemStart+2).filter(s=>s.includes('|'));
  const tableTop=560;
  rect(0,tableTop-18,557,20,navy);
  text('Description',7,tableTop-11,8,true,'1 1 1');
  text('Unit cost',340,tableTop-11,8,true,'1 1 1');
  text('Qty',430,tableTop-11,8,true,'1 1 1');
  text('Amount',485,tableTop-11,8,true,'1 1 1');
  let iy=tableTop-36;
  itemLines.forEach((row,i)=>{
    const parts=row.split('|').map(v=>v.trim());
    if(i%2===0)rect(0,iy-6,557,22,'0.95 0.96 0.97');
    text(parts[0]||'',7,iy,7.2);
    text(parts[2]||'',340,iy,7.2);
    text(parts[1]||'',435,iy,8);
    text(parts[3]||'',485,iy,7.2);
    iy-=24;
  });
  rule(0,iy+7,557,iy+7,'0.82 0.84 0.87',0.6);

  const totals=lines.filter(s=>/^(Subtotal|Shipping|Discount|TOTAL PAID):/.test(s));
  const noteY=Math.max(iy-26,260);
  rect(0,noteY-19,365,17,navy);
  text('Special notes and instructions',7,noteY-13,7.5,true,'1 1 1');
  [
    'Please check your goods upon delivery and confirm the size, colour',
    'and design against your order. For delivery enquiries, contact us',
    'using the phone number or email shown in the company letterhead.',
    'This invoice confirms payment received for the order above.'
  ].forEach((s,i)=>text(s,7,noteY-37-i*13,7.2));
  let ty=noteY-4;
  totals.forEach((s)=>{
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
  text('Thank you for your business!',38,85,11,true,navy);
  text('OfficialBamClothings Limited | Online and Offline Store',38,69,7.2);
  text('This electronic invoice is your proof of successful payment.',38,56,7);

  const stream=ops.join('\n');
  const imageObject=Buffer.concat([
    Buffer.from('<< /Type /XObject /Subtype /Image /Width 170 /Height 230 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length '+logoBytes.length+' >>\nstream\n','ascii'),
    logoBytes,Buffer.from('\nendstream','ascii')
  ]);
  const contentObject=Buffer.from('<< /Length '+Buffer.byteLength(stream,'ascii')+' >>\nstream\n'+stream+'\nendstream','ascii');
  const objects=[
    null,
    Buffer.from('<< /Type /Catalog /Pages 2 0 R >>','ascii'),
    Buffer.from('<< /Type /Pages /Kids [3 0 R] /Count 1 >>','ascii'),
    Buffer.from('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> /XObject << /Logo 7 0 R >> >> /Contents 6 0 R >>','ascii'),
    Buffer.from('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>','ascii'),
    Buffer.from('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>','ascii'),
    contentObject,imageObject
  ];
  let chunks=[Buffer.from('%PDF-1.4\n','ascii')],offsets=[0],length=chunks[0].length;
  for(let i=1;i<objects.length;i++){
    offsets[i]=length;
    const head=Buffer.from(i+' 0 obj\n','ascii'),tail=Buffer.from('\nendobj\n','ascii');
    chunks.push(head,objects[i],tail);length+=head.length+objects[i].length+tail.length;
  }
  const xrefOffset=length;
  let xref='xref\n0 '+objects.length+'\n0000000000 65535 f \n';
  for(let i=1;i<objects.length;i++)xref+=String(offsets[i]).padStart(10,'0')+' 00000 n \n';
  xref+='trailer\n<< /Size '+objects.length+' /Root 1 0 R >>\nstartxref\n'+xrefOffset+'\n%%EOF';
  chunks.push(Buffer.from(xref,'ascii'));
  return Buffer.concat(chunks);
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
