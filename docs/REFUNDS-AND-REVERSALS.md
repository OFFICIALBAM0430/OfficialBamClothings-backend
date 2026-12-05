# Refunds and Payment Reversals

## Admin endpoint
`POST /api/v1/refunds/admin/orders/:orderId/refunds`

Requires an ADMIN or SUPER_ADMIN access token.

Body:
```json
{
  "amount_minor": 250000,
  "reason": "Customer returned the item in accordance with the return policy."
}
```

Amounts use the order currency's minor unit. For NGN, this is kobo. The server selects the successful Paystack payment, locks it, checks already completed and pending refund requests, and prevents total refunds from exceeding the original captured payment.

The backend sends the transaction reference, amount, currency, customer note and a unique merchant refund reference to Paystack. The local refund remains pending until a verified Paystack refund webhook confirms the final state.

## Customer refund history\n\n`GET /api/v1/refunds/orders/:orderId` (authenticated). Customers can only view refunds for their own order. Administrators can view refunds for any order. Provider references and internal reconciliation fields are not exposed.\n\n## Reconciliation
`POST /api/v1/refunds/admin/refunds/:refundId/reconcile`

Use this for an uncertain initiation or a missed webhook. It queries Paystack by the merchant refund reference. Do not manually submit a second refund when the first request's outcome is unknown.

## Ledger treatment
Only `refund.processed` posts a balanced journal:
- Debit `ORDER_ESCROW_{CURRENCY}`
- Credit `PAYMENT_CLEARING_{CURRENCY}`

The journal reference is unique per refund, so duplicate webhook delivery does not double-post. The order is marked `PARTIALLY_REFUNDED` or `REFUNDED` after the provider confirms processing.

A pending, processing or needs-attention refund does not reverse the escrow ledger. A failed refund does not reverse the ledger.

## Paystack events
The webhook handles `refund.pending`, `refund.processing`, `refund.needs-attention`, `refund.failed` and `refund.processed`. Paystack can take up to 10 business days to deliver processed funds to a customer after the refund is marked processed.

## Important
This is a payment-provider refund workflow and internal escrow-style accounting. It is not a regulated escrow service or a guarantee of segregated funds. Real refund availability depends on the merchant's Paystack balance, transaction eligibility, channel and Paystack's processing rules.
