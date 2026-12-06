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

## Customer refund history

`GET /api/v1/refunds/orders/:orderId` (authenticated). Customers can only view refunds for their own order. Administrators can view refunds for any order. Provider references and internal reconciliation fields are not exposed.

## Reconciliation
`POST /api/v1/refunds/admin/refunds/:refundId/reconcile`

Use this for an uncertain initiation or a missed webhook. It queries Paystack by the merchant refund reference. Do not manually submit a second refund when the first request's outcome is unknown.

## Ledger treatment
Only `refund.processed` posts a balanced journal, and the source depends on whether merchant release has happened:
- Before merchant release: debit `ORDER_ESCROW_{CURRENCY}`; credit `PAYMENT_CLEARING_{CURRENCY}`.
- After merchant release: debit `MERCHANT_PAYABLE_{CURRENCY}`; credit `PAYMENT_CLEARING_{CURRENCY}`.

The journal reference is unique per refund, so duplicate webhook delivery cannot double-post the same refund. Post-release refunds first cancel eligible unsent supplier payout requests and release their internal reservations back to merchant payable. A supplier transfer already in progress or paid blocks automatic refund handling and requires manual financial review.

Refund webhook state transitions lock the order before the refund row, matching the lock order used by refund requests and supplier transfers. This serializes concurrent partial refunds and finalization. A delayed pending/failed event cannot downgrade a refund after Paystack has confirmed it as processed, including the interval when the provider is processed but local ledger finalization is still pending. The signed `refund.*` event name is authoritative over a stale `data.status`.

A pending, processing or needs-attention refund does not reverse the ledger. A failed refund does not reverse the ledger. The order is marked `PARTIALLY_REFUNDED` or `REFUNDED` after the provider confirms processing and the matching ledger journal commits.

## Paystack events
The webhook handles `refund.pending`, `refund.processing`, `refund.needs-attention`, `refund.failed` and `refund.processed`. Paystack can take up to 10 business days to deliver processed funds to a customer after the refund is marked processed.

## Important
This is a payment-provider refund workflow and internal escrow-style accounting. It is not a regulated escrow service or a guarantee of segregated funds. Real refund availability depends on the merchant's Paystack balance, transaction eligibility, channel and Paystack's processing rules.


Ledger safety: source-account balances are checked inside the same serializable database transaction as the journal. The source ledger account row is locked before its entries are read, and account locks are acquired in a stable account-code order. If a provider-confirmed refund cannot be matched by a sufficient internal source balance, the journal is not posted and the refund remains locally in `PROCESSING` with provider status preserved for reconciliation. It must not be marked complete until the matching ledger reversal commits. This is an internal accounting safeguard; it does not create segregated bank funds or guarantee that Paystack can fund a refund.

## Recovering a provider-processed refund
If Paystack reports `processed` but local ledger finalization previously failed, the refund remains `PROCESSING` with `provider_status=processed`. An administrator can safely repeat `POST /api/v1/refunds/admin/refunds/:refundId/reconcile`. Reconciliation looks up the existing Paystack refund by its original merchant reference and re-enters the idempotent finalization path; it does not create a second refund. If the source ledger still lacks sufficient funds, finalization remains pending and the reconciliation event records the unresolved outcome. Resolve the underlying ledger discrepancy before retrying. Never manually mark the refund complete.

## Automated local finalization recovery
The application starts a background recovery job with the API process. Every five minutes it selects up to 25 refunds whose local status is `PROCESSING` and whose stored Paystack provider status is `processed`, oldest update first. It retries only the local idempotent ledger-finalization operation using the original refund record. It never calls Paystack's refund-creation endpoint and never creates a new provider refund. Failed items remain pending for a later attempt and are logged for operational monitoring. The batch is bounded and overlapping runs in the same process are skipped. Multiple application instances remain safe through the existing order-first database row locks and unique ledger journal references. This worker does not replace admin reconciliation for ambiguous provider statuses, and it does not resolve an insufficient source balance by inventing funds; the underlying ledger discrepancy must be investigated.


## Access control

Refund request and reconciliation routes require `FINANCE_ADMIN` or `SUPER_ADMIN`. General `ADMIN` accounts cannot initiate or reconcile refunds.
