# Customer notifications

## Current delivery channel

This phase implements authenticated in-app notifications stored in PostgreSQL. Notifications are user-scoped, paginated, and support unread counts and read state. The service is designed so order, payment, refund and shipment workflows can create notifications without exposing records belonging to another customer.

## Endpoints

All endpoints require a valid access token.

- `GET /api/v1/notifications?page=1&limit=20&unread_only=true`
- `GET /api/v1/notifications/unread-count`
- `PATCH /api/v1/notifications/:notificationId/read`
- `PATCH /api/v1/notifications/read-all`

The page size is capped at 50. A customer can only read or update their own notifications.

## Creating a notification from a backend workflow

Use `createNotification` from `src/services/notification.service.js`:

```js
await createNotification({
  userId: order.user_id,
  type: 'ORDER_STATUS',
  title: 'Your order has been shipped',
  message: 'Your order is on its way.',
  data: { order_id: String(order.id) }
});
```

Only include non-sensitive identifiers and presentation data. Never include payment secrets, bank details, access tokens, or full provider payloads.

## Event integrations already connected

- Successful Paystack payment verification creates a payment-confirmed notification.
- Refund finalization creates a refund-processed notification.
- Successful AfterShip shipment registration creates a shipment notification.
- The order is marked delivered only after every shipment is delivered; that transition creates one delivery notification.

These event writes are currently best-effort after the underlying business transaction. A notification storage outage does not undo a confirmed payment, refund, or delivery, but the notification can be missed. A transactional notification outbox is the next reliability improvement.

## Later notification channels

Email delivery through Brevo and browser/mobile push delivery should be added as separate channels with customer preferences, delivery retries, and an asynchronous queue. In-app notifications remain the source of truth for the notification inbox.

## Database

Migration `20261207110000-create-notifications.js` creates the notifications table. It has not been executed.