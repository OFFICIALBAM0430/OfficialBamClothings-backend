# Neon production migration readiness review

**Status: HOLD — do not apply production migrations yet.**

This is a source/configuration review, not a live inspection of the Neon database. The production schema, `SequelizeMeta` contents, backup status and restore capability must be verified in Neon before migration approval.

## Findings from the repository review

- Sequelize CLI production migrations use `MIGRATION_DATABASE_URL`, intended for Neon's direct (non-pooled) endpoint. Runtime traffic continues to use the pooled `DATABASE_URL`.
- TLS certificate verification is enabled (`rejectUnauthorized: true`). Do not weaken it.
- The repository contains the identity, catalogue, inventory/supplier, cart/order/payment/ledger, shipping, refund, supplier-payout, Google sign-in, notification, webhook inbox, shared rate-limit, audit immutability, MFA, operational alert and financial audit export migrations.
- The two-day return-window migration follows the earlier seven-day schema migration. The final policy is 48 hours; do not remove or skip either migration.
- Outbox, webhook inbox, rate-limit, MFA and operational-alert workers must remain disabled until their corresponding schema and indexes are verified.
- CI has applied the migration set to disposable PostgreSQL successfully. This does not prove the live Neon schema is empty, current, backed up or restorable.
- Render startup logs have reported database errors in order-expiry, merchant-release and refund-recovery jobs. This is consistent with the required production schema not being present, but the exact Neon schema state must be checked before concluding which migration is missing.
- The application does not run migrations automatically during build or startup. Keep that separation.

## Pre-migration controls

1. Confirm the Neon project and branch are the intended production target.
2. In Neon, create a recoverable backup/restore point using the plan's supported controls. Confirm retention and recovery options.
3. Complete a restore drill to a separate branch/database before production changes. A backup that has never been restored is not verified.
4. Record the PostgreSQL major version and confirm required extensions/functions are available.
5. Check current migration history and schema using the read-only SQL below.
6. Run `npm run migrate:status` locally with `MIGRATION_DATABASE_URL` set to Neon's direct connection string. Do not set this variable on Render. Do not paste it into chat or commit it.
7. Compare the applied list against the repository migration files. Investigate any missing, extra or partially applied migration before running `npm run migrate`.
8. Keep all outbox/monitoring flags false and supplier transfers disabled during migration.

## Read-only Neon inspection SQL

Run this in the Neon SQL Editor for the exact branch you intend to migrate. It does not modify data.

```sql
-- 1. Server version and current database/branch context
SELECT current_database() AS database_name,
       current_user AS database_user,
       version() AS postgres_version,
       current_timestamp AS inspected_at;

-- 2. Sequelize migration history (an error that the relation does not exist
-- means the migration history table has not yet been initialized).
SELECT name
FROM "SequelizeMeta"
ORDER BY name;

-- 3. Core application tables and operational tables
SELECT table_name
FROM information_schema.tables
WHERE table_schema = 'public'
  AND table_type = 'BASE TABLE'
ORDER BY table_name;

-- 4. Required operational/finance tables and their presence
WITH required(table_name) AS (
  VALUES
    ('users'), ('roles'), ('products'), ('product_variants'), ('inventory'),
    ('orders'), ('order_items'), ('payments'), ('refunds'),
    ('ledger_accounts'), ('ledger_transactions'), ('ledger_entries'),
    ('merchant_releases'), ('shipments'), ('shipment_checkpoints'),
    ('supplier_payouts'), ('supplier_payout_destinations'),
    ('financial_audit_logs'), ('financial_audit_outbox'),
    ('notifications'), ('notification_outbox'), ('email_notification_outbox'),
    ('notification_preferences'), ('webhook_events'),
    ('api_rate_limit_counters'), ('admin_mfa_credentials'),
    ('operational_alert_states'), ('financial_audit_export_outbox')
)
SELECT required.table_name,
       (actual.table_name IS NOT NULL) AS exists_in_public_schema
FROM required
LEFT JOIN information_schema.tables actual
  ON actual.table_schema = 'public'
 AND actual.table_name = required.table_name
ORDER BY required.table_name;

-- 5. Critical audit triggers
SELECT trigger_name, event_manipulation, action_timing, action_statement
FROM information_schema.triggers
WHERE trigger_schema = 'public'
  AND (event_object_table = 'financial_audit_logs'
       OR trigger_name = 'financial_audit_export_after_insert')
ORDER BY event_object_table, trigger_name, event_manipulation;

-- 6. Required PostgreSQL functions
SELECT routine_name
FROM information_schema.routines
WHERE routine_schema = 'public'
  AND routine_name IN (
    'prevent_financial_audit_log_mutation',
    'enqueue_financial_audit_export_event'
  )
ORDER BY routine_name;
```

If `SequelizeMeta` is absent, the query in section 2 will fail independently; do not create it manually. Let Sequelize CLI initialize migration storage only after the target database and backup are confirmed.

## Migration execution (only after explicit release approval)

Run locally from the repository root in a protected terminal:

```bash
npm run migrate:status
npm run migrate
npm run migrate:status
```

Use the direct Neon connection string only in the local protected environment variable `MIGRATION_DATABASE_URL`. Never put it in shell command text, Git, Render environment variables or chat. Runtime `DATABASE_URL` remains pooled.

Do not run `db:migrate:undo:all`, manually edit `SequelizeMeta`, skip timestamps or run only a later migration. If a migration fails partway, stop immediately, preserve the error and inspect the actual schema/history before retrying; do not blindly rerun it.

## Post-migration validation

- Confirm all expected migrations are recorded in `SequelizeMeta`.
- Confirm every required table, index, unique constraint, foreign key, check constraint and trigger exists.
- Confirm the financial audit append-only trigger rejects UPDATE/DELETE/TRUNCATE in an isolated test transaction.
- Confirm the audit export trigger enqueues a row after a controlled audit insert in an isolated test transaction.
- Confirm the 48-hour return-window code and database values agree.
- Confirm API health and controlled admin queue health checks.
- Enable each worker flag individually only after its queue/table is verified and its delivery path has passed a controlled test.
- Keep `PAYSTACK_SUPPLIER_TRANSFERS_ENABLED=false`; migration completion is not authorization for real supplier transfers.

## Approval record

Before production migration, record the approved Neon project/branch, backup/restore evidence, migration operator, release window, expected migration count, rollback/recovery owner and explicit approval. This document does not authorize production migration by itself.
