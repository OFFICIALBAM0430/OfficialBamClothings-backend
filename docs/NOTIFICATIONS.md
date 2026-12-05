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

## Next integration points

Connect notification creation to successful payment confirmation, order status changes, shipment updates, refund status changes, and account security events. Email and browser/mobile push delivery are separate channels and should be added with user preferences and an asynchronous delivery queue.

## Database

Migration `20261207110000-create-notifications.js` creates the notifications table. It has not been executed.