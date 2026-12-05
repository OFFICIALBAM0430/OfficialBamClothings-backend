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

- `ORDER_SHIPPED`: shipment registration and order fulfilment update.
- `ORDER_DELIVERED`: carrier webhook confirms all shipments delivered and the order delivery state is committed.

Other order/payment/refund notifications should be added at their authoritative service transaction boundaries, not by calling the notification service after a state change.

## Migration and activation

The migration has been created but has **not** been run:

```bash
npx sequelize-cli db:migrate
```

The notification worker remains disabled by default. After the migration succeeds, set:

```env
NOTIFICATION_OUTBOX_ENABLED=true
```

Restart the API process to start the worker. Do not enable the worker before the migration exists.

## Monitoring

Administrators can inspect delivery counts, the oldest pending event age, and recent failed event codes at:

```
GET /api/v1/financial-reconciliation/admin/notification-outbox
```

The endpoint is protected by the existing ADMIN/SUPER_ADMIN authorization middleware. It does not return customer message text or notification data.
