# Carrier tracking — AfterShip

OfficialBamClothings uses AfterShip Tracking API (version 2026-07) as the first carrier aggregator. AfterShip accepts a tracking number and optional carrier slug, can detect a carrier when the slug is omitted, and sends tracking updates to a configured webhook.

## Environment
- `AFTERSHIP_API_KEY`: API key from AfterShip Settings > Developers > API keys.
- `AFTERSHIP_WEBHOOK_SECRET`: webhook secret from AfterShip Settings > Notifications / Webhooks.

Never expose either value to the frontend or commit real values to GitHub.

## Admin: register a shipment
`POST /api/v1/shipping/admin/orders/:orderId/shipments`

Requires ADMIN or SUPER_ADMIN.

Body:
```json
{
  "tracking_number": "CARRIER_TRACKING_NUMBER",
  "carrier_slug": "dhl"
}
```

The carrier slug is optional. If omitted, AfterShip attempts carrier detection. Use the exact slug from AfterShip's courier list. A shipment is persisted before provider registration so failed registrations can be retried without losing the tracking number; check its status before retrying.

## Customer: view shipment timeline
`GET /api/v1/shipping/orders/:orderId/tracking`

Authenticated customers can view only their own order; administrators can view any order.

## Webhook
Configure the AfterShip webhook URL as:

`https://YOUR_API_HOST/api/v1/webhooks/aftership`

Select shipment status updates. If your AfterShip account offers Pending time updates, you may enable them as well; the backend routes `tracking_pending_time` to the operational-alert service (it does not change the customer-facing shipment status). Estimated-delivery-date events are not currently required. The endpoint verifies the `aftership-hmac-sha256` signature against the exact raw request body using `AFTERSHIP_WEBHOOK_SECRET`. Duplicate checkpoint hashes are ignored. Pending-time events generate a rate-limited operational alert when `OPERATIONAL_ALERTS_ENABLED=true`; they do not create a customer notification or modify shipment status. Keep this feature flag disabled until the operational-alert recipient and email provider are configured and tested.

## Delivery and return policy
For orders with multiple shipments, the order is considered delivered only when every shipment has a `Delivered` carrier status. The two-day (48-hour) return window starts from the latest confirmed shipment delivery timestamp. Label creation, information received, transit, out-for-delivery, exception, or failed statuses never start the return window.

The existing admin delivery-confirmation endpoint remains available as a documented manual exception. Carrier delivery is not guaranteed proof that the customer personally received the parcel; configure signature/proof-of-delivery options with the carrier where appropriate.

## Provider documentation
- Authentication and tracking API: https://www.aftership.com/docs/tracking/quickstart/authentication
- API quick start: https://www.aftership.com/docs/tracking/quickstart/api-quick-start
- Webhook signature: https://www.aftership.com/docs/tracking/webhook/webhook-signature
