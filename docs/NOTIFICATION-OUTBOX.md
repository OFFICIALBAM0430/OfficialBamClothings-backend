# Transactional notification outbox

The notification outbox makes in-app notification delivery reliable for business events that must not be lost when a request or webhook finishes.

## Behaviour

- Business state changes and their notification outbox event are inserted in the same Sequelize transaction.
- If the business transaction rolls back, the notification event rolls back too.
- The worker materializes an in-app `notifications` row and marks the outbox event delivered in one database transaction.
- A unique deduplication key prevents duplicate in-app notifications when a worker retries.
- The worker processes up to 50 due events every 10 seconds, uses row locks, retries failures with exponential backoff, and marks an event `FAILED` after 10 attempts.
- Error reporting stores an error class/code only; customer notification content is not exposed through the admin health endpoint.

## Current event coverage

- `ORDER_PLACED`: order creation and stock reservation transaction.
- `ORDER_EXPIRED`: payment reservation expiry, payment-state update, and stock release transaction.
- `PAYMENT_SUCCESS`: verified Paystack payment and order payment-state transaction.
- `REFUND_REQUESTED`: refund record creation and audit event transaction.
- `REFUND_PROCESSED`: refund ledger reversal and order refund-state transaction.
- `REFUND_FAILED`: Paystack failure status and order refund-state transaction.
- `ORDER_SHIPPED`: shipment registration and order fulfilment update.
- `SHIPMENT_IN_TRANSIT`: carrier reports that a shipment is moving through its network.
- `SHIPMENT_OUT_FOR_DELIVERY`: carrier reports that a shipment is out for delivery.
- `SHIPMENT_EXCEPTION`: carrier reports an exception or failed delivery update.
- `ORDER_DELIVERED`: carrier webhook confirms all shipments delivered and the order delivery state is committed.

The in-app and Brevo email channels use separate outbox tables and workers. Each supported business event is enqueued into both outboxes in the originating business transaction. A Brevo outage does not block in-app delivery. The email worker sends only to users with a verified email address; unverified or missing addresses are marked `SKIPPED`. Email retries use exponential backoff and become `FAILED` after 10 attempts. The email worker claims each row with a two-minute processing lease before calling Brevo, so concurrent workers do not send the same pending row simultaneously and database locks are not held during the HTTP request. An interrupted send may be retried after its lease expires; email delivery is therefore at-least-once, not exactly-once. The email worker uses the existing `src/config/email.js` Brevo client and does not expose provider response bodies or customer content through health monitoring. Missing or unverified email addresses are skipped. Essential order, payment, expiry, and refund emails cannot be disabled through customer preferences. Shipment-progress emails can be disabled by the customer; in-app notifications are unaffected. Shipment email preference defaults to enabled.

Customers can read and update their preference using authenticated endpoints:

- `GET /api/v1/notifications/preferences`
- `PATCH /api/v1/notifications/preferences` with `{ "email_shipping_updates": false }` or `true`.

The response explicitly indicates `essential_transactional_emails: true`. Unsupported preference fields are rejected. Push delivery is not implemented.

## Migration and activation

The migrations have been created but have **not** been run:

```bash
npx sequelize-cli db:migrate
```

All notification workers remain disabled by default. Apply the notification, email outbox, and preference migrations before enabling their workers.

```env
NOTIFICATION_OUTBOX_ENABLED=true
EMAIL_NOTIFICATION_OUTBOX_ENABLED=true
```

Restart the API process to start the worker. Do not enable the worker before the migration exists.

## Monitoring

Administrators can inspect delivery counts, the oldest pending event age, and recent failed event codes at:

```
GET /api/v1/financial-reconciliation/admin/notification-outbox
GET /api/v1/financial-reconciliation/admin/email-notification-outbox
```

Both endpoints are protected by the existing ADMIN/SUPER_ADMIN authorization middleware. It does not return customer message text or notification data.
