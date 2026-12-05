# Seven-day return window and merchant release

## Delivery confirmation
Carrier tracking through AfterShip is now connected to shipment records and the order delivery lifecycle. An administrator can still manually confirm delivery through:

`POST /api/v1/merchant-releases/admin/orders/:orderId/delivered`

The endpoint is restricted to ADMIN and SUPER_ADMIN. It records `delivered_at`, sets fulfilment to `DELIVERED`, and calculates `return_window_ends_at` as exactly seven days (168 hours) after confirmation. Repeating the manual request does not reset the window.

For orders with multiple shipments, carrier tracking marks the order delivered only after every shipment has a Delivered status. The return window starts at the latest confirmed shipment delivery timestamp.

## Internal merchant payable release
The merchant release worker checks due delivered orders every five minutes. It only moves the amount from `ORDER_ESCROW_<CURRENCY>` to `MERCHANT_PAYABLE_<CURRENCY>` in the internal double-entry ledger after the return window expires. It skips orders with active refund states, no successful Paystack payment, an existing release, or no positive remaining balance. Processed refunds are deducted from the releasable amount.

This journal is an **internal accounting event only**. It is not a Paystack transfer, bank payout, or proof that money remained physically held for seven days. OfficialBamClothings has selected Paystack automated settlement to one company bank account; Paystack controls the actual settlement schedule independently of this timer. Funds may have reached the company bank account before the return window expires.

## Refund and supplier policy
Refund requests are processed through Paystack subject to provider rules and available balance. The current implementation blocks automatic refunds after an order has been posted to merchant payable; a post-release refund recovery/reconciliation workflow is still required before treating that scenario as fully automated.

Suppliers are fulfilment/inventory providers, not customer-payment beneficiaries. Supplier payments are separate business expenses and are not initiated by this release worker.

## Return policy
The return-window policy is seven calendar days (168 hours), including weekends. Delivery status and customer-facing return-policy wording must be aligned with the published store terms and applicable consumer-protection requirements.
