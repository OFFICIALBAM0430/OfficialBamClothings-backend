# Outbox deployment checklist

This checklist covers the financial audit, in-app notification, Brevo email notification, durable webhook inbox, shared rate-limit counters, and append-only financial audit protections. The migrations have been committed but must be applied to the target PostgreSQL database before any outbox worker is enabled.

## Before migration

- Confirm the deployment is connected to the intended PostgreSQL database.
- Take and verify a restorable database backup.
- Confirm the API release contains the outbox models, services, jobs, and tests.
- Keep all worker flags disabled during the migration:
  `FINANCIAL_AUDIT_OUTBOX_ENABLED=false`
  `NOTIFICATION_OUTBOX_ENABLED=false`
  `EMAIL_NOTIFICATION_OUTBOX_ENABLED=false`
  `WEBHOOK_INBOX_ENABLED=false`
  `FINANCIAL_AUDIT_EXPORT_ENABLED=false`

## Migration dependencies and order

Run the normal Sequelize migration command so pending migrations are applied in timestamp order. The outbox dependencies are:

1. `20261206130000-create-financial-audit-logs.js` creates `financial_audit_logs`.
2. `20261207110000-create-notifications.js` creates `notifications`.
3. `20261207120000-create-financial-audit-outbox.js` adds the unique outbox event reference to the audit log and creates `financial_audit_outbox`.
4. `20261207130000-create-notification-outbox.js` creates `notification_outbox`.
5. `20261207140000-create-email-notification-outbox.js` creates `email_notification_outbox`.
6. `20261207150000-create-notification-preferences.js` creates `notification_preferences`.
7. `20261207160000-create-webhook-events.js` creates the durable Paystack/AfterShip webhook inbox.
8. `20261207170000-create-api-rate-limit-counters.js` creates shared, HMAC-keyed production rate-limit counters.
9. `20261207180000-enforce-financial-audit-log-immutability.js` adds a PostgreSQL trigger preventing UPDATE, DELETE and TRUNCATE of financial audit records.
10. `20261207190000-add-finance-admin-role.js` adds the restricted `FINANCE_ADMIN` staff role.
11. `20261207200000-add-admin-authenticator-mfa.js` creates encrypted authenticator credentials and session step-up timestamps.
12. `20261207210000-create-operational-alert-states.js` creates shared database-backed operational alert cooldown leases.
13. `20261207220000-create-financial-audit-export-outbox.js` creates a database-triggered append-only export queue and backfills existing audit records.

The repository also contains earlier identity, catalogue, inventory, checkout, shipping, refund, supplier payout, and Google sign-in migrations. Do not skip or manually reorder pending migrations. Sequelize will skip migrations already recorded in `SequelizeMeta`.

Run:

```bash
npx sequelize-cli db:migrate
```

## Verify before enabling workers

Verify the following tables and columns exist in the intended database:

- `financial_audit_logs.outbox_event_id` (unique)
- `financial_audit_outbox`
- `notifications.dedupe_key` (unique)
- `notification_outbox`
- `email_notification_outbox`
- `notification_preferences` with the unique `user_id` and `email_shipping_updates` preference
- `webhook_events` with unique `(provider, event_key)` and status/retry/lease indexes
- `api_rate_limit_counters` with hashed primary keys and reset-time index
- `admin_mfa_credentials` with encrypted TOTP secrets and `auth_sessions.admin_mfa_verified_at`
- `operational_alert_states` for shared alert deduplication
- `financial_audit_export_outbox` with trigger `financial_audit_export_after_insert`
- `financial_audit_logs` append-only trigger and trigger function

Verify all three outbox tables have their status/retry indexes and the preference table has its unique user constraint. Confirm the API can authenticate to the database and that the admin health endpoints return zero or expected counts:

- `GET /api/v1/financial-reconciliation/admin/audit-outbox`
- `GET /api/v1/financial-reconciliation/admin/notification-outbox`
- `GET /api/v1/financial-reconciliation/admin/email-notification-outbox`
- `GET /api/v1/financial-reconciliation/admin/webhook-inbox`

## Enable workers

Only after schema verification, set:

```env
FINANCIAL_AUDIT_OUTBOX_ENABLED=true
NOTIFICATION_OUTBOX_ENABLED=true
EMAIL_NOTIFICATION_OUTBOX_ENABLED=true
WEBHOOK_INBOX_ENABLED=true
```

Restart the API and monitor all four admin health endpoints and confirm webhook events are being processed; configure and verify the external WORM audit receiver before enabling `FINANCIAL_AUDIT_EXPORT_ENABLED=true`; configure `RATE_LIMIT_KEY_SECRET` and the hosting-specific `TRUST_PROXY` value before production traffic. Investigate any events that reach `FAILED`; do not delete failed events to hide delivery problems.

## Rollback

Do not run `db:migrate:undo:all`. If a migration must be reversed, stop the API workers first, assess whether the outbox contains undelivered events, export/retain any required audit evidence, and plan a controlled rollback. The financial audit outbox is operational audit evidence; dropping it casually can destroy pending records.
