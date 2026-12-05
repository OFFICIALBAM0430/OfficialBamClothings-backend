# Seven-day return window and merchant release

## Delivery confirmation
An administrator confirms delivery through:

`POST /api/v1/merchant-releases/admin/orders/:orderId/delivered`

The endpoint is restricted to ADMIN and SUPER_ADMIN. It records `delivered_at`, sets fulfilment to `DELIVERED`, and calculates `return_window_ends_at` as exactly seven days (168 hours) after confirmation. Repeating the request does not reset the window.

## Automatic release
The merchant release worker checks due delivered orders every five minutes. It only moves funds from `ORDER_ESCROW_<CURRENCY>` to `MERCHANT_PAYABLE_<CURRENCY>` after the return window expires. It skips orders with active refund states, no successful Paystack payment, an existing release, or no positive remaining balance. Processed refunds are deducted from the releasable amount.

The release is recorded once per order and journaled in the internal double-entry ledger. It is **not a bank payout or Paystack transfer**. A separate merchant payout integration is still required to move merchant payable balances to an external account.

## Important operational limitation
Delivery is currently confirmed by an authenticated admin action. Carrier tracking/webhook integration has not yet been connected, so do not treat a carrier status as verified delivery until that integration exists. The return-window policy is 7 calendar days (168 hours), including weekends.
