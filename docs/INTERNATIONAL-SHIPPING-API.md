# International Shipping API

Shipping is configured by administrators; no shipping price is accepted from the storefront.

## Admin setup
- `POST /api/v1/shipping/zones` — create a zone with ISO 3166-1 alpha-2 country codes, e.g. `{"name":"West Africa","country_codes":["NG","GH","SN"]}`.
- `GET /api/v1/shipping/zones` — list zones and rates (ADMIN/SUPER_ADMIN).
- `PATCH /api/v1/shipping/zones/:zoneId` — update a zone name or active flag.
- `POST /api/v1/shipping/zones/:zoneId/rates` — add a currency-specific service rate.
- `PATCH /api/v1/shipping/rates/:rateId` — update a rate or deactivate it.

A rate has `name`, `service_code`, `currency_code`, `flat_rate_minor`, optional `free_shipping_threshold_minor`, `min_delivery_days`, and `max_delivery_days`. Amounts are integer minor units. Rates must be configured for the currency used by the cart. Configure the actual amounts and supported currencies from your shipping contracts; they are not hardcoded.

Each country may belong to only one active zone. To move a country, deactivate or edit the existing zone before activating another overlapping zone.

## Customer quote
- `POST /api/v1/shipping/quotes` (authenticated)
- Body: `{"shipping_address_id":123}`

The server checks address ownership, cart contents, product and variant status, cart currency, matching active zone, and active rates. It creates one quote per available service. Quotes expire after 20 minutes and are tied to the customer, cart, address, subtotal, currency and rate. A later cart or address change requires a fresh quote.

Unsupported destinations return HTTP 422 and must be handled as a manual support quote; the API never invents a price.

## Checkout integration
Order creation must consume a still-active quote belonging to the same user and cart, then revalidate the address, currency and subtotal inside the order-creation transaction. The client must send only the quote ID, never a shipping amount.
