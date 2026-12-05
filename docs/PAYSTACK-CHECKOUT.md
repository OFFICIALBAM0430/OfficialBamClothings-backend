# Paystack Checkout

## Environment
- `PAYSTACK_SECRET_KEY`: server-only Paystack secret key.
- `PAYSTACK_WEBHOOK_SECRET`: signing secret beginning with `whsec_` (recommended).
- `PAYSTACK_SUPPORTED_CURRENCIES`: comma-separated currencies enabled for this Paystack merchant account; defaults to `NGN`.
- `PAYSTACK_CALLBACK_URL`: optional HTTPS frontend callback URL.
- `ORDER_RESERVATION_MINUTES`: temporary stock hold, default 30 minutes.

Never put Paystack secret keys in frontend code or commit real credentials.

## Initialize payment
`POST /api/v1/payments/initialize` (authenticated)

Body: `{"order_id":123}`

The backend loads the customer's order, checks ownership, pending status and unexpired stock reservation, then initializes the transaction using the server-calculated order total and customer's account email. The client receives an authorization URL and access code.

## Verify payment
`GET /api/v1/payments/:reference/verify` (authenticated)

The backend calls Paystack's verify endpoint and checks the reference, success status, exact amount and currency. Only a verified successful payment marks the order paid. Successful payments are posted once to the internal escrow-style ledger. A successful payment received after stock reservation expiry is recorded but moved to `PAYMENT_REVIEW`; it must not be automatically fulfilled.

## Webhook
`POST /api/v1/webhooks/paystack`

The route reads the raw request body before JSON parsing and validates Paystack's timestamped `Paystack-Signature` using `PAYSTACK_WEBHOOK_SECRET`. It supports the legacy `x-paystack-signature` while the signing-secret header is not configured. For `charge.success`, the backend independently verifies the transaction with Paystack before changing order/payment state.

## Currency note
Paystack's supported currencies depend on its current API and merchant account configuration. This backend defaults to NGN and requires an explicit server-side allowlist for any additional enabled currencies. Product catalogue currencies alone do not imply that the merchant can collect those currencies through Paystack.

## Outstanding before live launch
- Configure test and live credentials and the webhook signing secret in the hosting provider's environment settings.
- Expose the HTTPS webhook URL in the Paystack dashboard.
- Implement and run the expired-order stock-release worker.
- Test successful, failed, abandoned, duplicate webhook, amount mismatch, currency mismatch and late-payment cases using Paystack test mode.
