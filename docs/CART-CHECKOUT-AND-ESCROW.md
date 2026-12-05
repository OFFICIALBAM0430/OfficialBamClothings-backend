# Cart, Checkout and Escrow Foundation

## Cart API

Base URL: `/api/v1/cart`. All routes require a verified, active customer session.

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/` | Read the current cart |
| POST | `/items` | Add a product variant |
| PATCH | `/items/:itemId` | Change quantity |
| DELETE | `/items/:itemId` | Remove an item |
| DELETE | `/` | Clear the cart |
| POST | `/checkout-preview` | Validate customer addresses and return a checkout summary |

Add item body:
```json
{ "variant_id": 12, "quantity": 2 }
```

Checkout preview body:
```json
{ "shipping_address_id": 4, "billing_address_id": 5 }
```

The cart accepts one currency at a time. Prices are read from active product variants on the server; the client cannot submit or override prices. Cart contents are not stock reservations. Stock is checked and reserved only when a complete order is created.

## Checkout status

The current checkout-preview endpoint intentionally does not create an order or initiate payment. It returns `AWAITING_SHIPPING_QUOTE` because international shipping must be priced server-side before the final order total is known. The next checkout step is a shipping-zone/rate service, followed by order creation and atomic stock reservation.

## Order and payment data model

The database migration creates:
- `orders` and `order_items`, including immutable product/SKU/price snapshots and fulfilment source.
- `payments` and `refunds`, with provider references and independent statuses.
- `ledger_accounts`, `ledger_transactions`, and `ledger_entries` for double-entry accounting.
- Cart and cart-item tables.

## Escrow ledger model

The ledger service posts balanced journals and uses unique reference types/IDs to prevent duplicate posting:
- Verified buyer payment: debit payment-provider clearing (asset), credit order escrow (liability).
- Approved refund from escrow: debit order escrow (liability), credit payment-provider clearing (asset).
- Escrow release: debit order escrow (liability), credit merchant payable (liability).

Every journal must balance: total debits equal total credits. Amounts are integer minor units and each ledger account is currency-specific. Ledger entries are append-only; reversals are new journals, not edits or deletions.

The ledger is an internal accounting record. It does not itself hold funds at a bank or make a payment provider's settlement legally segregated escrow. Before accepting real customer funds under an escrow arrangement, confirm the payment provider's supported settlement/refund model and obtain appropriate Nigerian legal/compliance advice. The Paystack integration must verify transactions server-side and process authenticated webhooks idempotently.

## Not yet enabled for live payment

No live payment endpoint is exposed yet. Shipping quotes, order creation with stock reservation, Paystack initialization/verification/webhook handling, refund execution, and escrow release conditions are still required before production checkout.
