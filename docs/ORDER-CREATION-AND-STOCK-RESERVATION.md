# Order Creation and Stock Reservation

## Endpoint
`POST /api/v1/orders` (authenticated)

Required header: `Idempotency-Key` (8–100 characters).

Body:
```json
{
  "shipping_quote_id": "UUID_FROM_SHIPPING_QUOTES",
  "billing_address_id": 123
}
```

The billing address is optional. The client does not send prices, currency, subtotal, shipping amount, total, stock source, or inventory IDs.

## Transactional behaviour
- Re-checks that the cart, products, variants, prices, shipping quote and customer-owned addresses are valid.
- Recalculates every line, subtotal and total on the server.
- Locks inventory rows and reserves available own-warehouse stock first, then eligible active supplier stock.
- Creates one order item and stock reservation for every inventory allocation, preserving product, SKU, size, colour, price and fulfilment-source snapshots.
- If any item cannot be fully allocated, the entire transaction rolls back; no partial order or reservation remains.
- Consumes the shipping quote, clears the cart, and gives the reservation a configurable expiry (`ORDER_RESERVATION_MINUTES`, default 30, bounded to 5–60 minutes).
- Repeated requests with the same user and idempotency key return the existing order.

## Important
Creating an order does not mean payment succeeded. It remains `PENDING_PAYMENT` / `UNPAID`. The next step is Paystack initialization, server-side verification and signed webhook processing. Expired unpaid reservations still need a scheduled release worker before live traffic.
