# Two-day return window and merchant release

## Delivery confirmation
Carrier tracking through AfterShip is connected to shipment records and the order delivery lifecycle. An administrator can still manually confirm delivery through:

`POST /api/v1/merchant-releases/admin/orders/:orderId/delivered`

The endpoint is restricted to ADMIN and SUPER_ADMIN. It records `delivered_at`, sets fulfilment to `DELIVERED`, and calculates `return_window_ends_at` as exactly two days (48 hours) after confirmation. Repeating the manual request does not reset the window.

For orders with multiple shipments, carrier tracking marks the order delivered only after every shipment has a Delivered status. The return window starts at the latest confirmed shipment delivery timestamp.

## Internal merchant payable release
The merchant release worker checks due delivered orders every five minutes. It only moves the amount from `ORDER_ESCROW_<CURRENCY>` to `MERCHANT_PAYABLE_<CURRENCY>` in the internal double-entry ledger after the 48-hour return window expires. It skips orders with active refund states, no successful Paystack payment, an existing release, or no positive remaining balance. Processed refunds are deducted from the releasable amount.

This journal is an **internal accounting event only**. It is not a Paystack transfer, bank payout, or proof that money remained physically held for two days. OfficialBamClothings has selected Paystack automated settlement to one company bank account; Paystack controls the actual settlement schedule independently of this timer. Funds may have reached the company bank account before the return window expires.

## Refund and supplier policy
Refund requests are processed through Paystack subject to provider rules and available balance. Refunds after internal release are supported through a separate double-entry journal: debit `MERCHANT_PAYABLE_<CURRENCY>` and credit `PAYMENT_CLEARING_<CURRENCY>`. The journal is idempotent and only posts when the merchant-payable ledger has sufficient balance. If that balance is insufficient (for example, if funds have already been paid out through a future payout process), the ledger reversal is rejected and the refund remains pending reconciliation; an administrator must resolve the funding/recovery shortfall before the refund can be marked complete. This does not initiate or guarantee a Paystack refund by itself.

If Paystack returns a duplicate-reference conflict (HTTP 409), a timeout, or a server-side error during refund initiation, the local refund is kept in `INITIATION_UNKNOWN` and its amount remains reserved. The system reconciles the same unique refund reference with Paystack before any further action; it must not blindly submit a second refund. Only a definite pre-acceptance rejection is recorded as `INITIATION_FAILED` and releases the local reservation. A missing Paystack secret is also treated as a known pre-call failure.\n\nAdministrators can inspect unresolved refund exceptions at `GET /api/v1/refunds/admin/refunds/exceptions` and retry a provider reconciliation at `POST /api/v1/refunds/admin/refunds/:refundId/reconcile`. A reconciliation retry queries Paystack; it does not submit a second refund. For a Paystack `needs-attention` refund, an administrator can submit the customer's bank details through `POST /api/v1/refunds/admin/refunds/:refundId/retry-with-customer-details`. The details are forwarded to Paystack and are not written to the application audit log or refund record. The retry is allowed only when Paystack reports `needs-attention` and the account currency matches the original payment. Each admin retry attempt and outcome is recorded in `refund_reconciliation_events` for audit.

Suppliers are fulfilment/inventory providers, not customer-payment beneficiaries. Supplier payments are separate business expenses and are not initiated by this release worker.

## Return policy
The return-window policy is two calendar days (48 hours), including weekends. Delivery status and customer-facing return-policy wording must be aligned with the published store terms and applicable consumer-protection requirements.
