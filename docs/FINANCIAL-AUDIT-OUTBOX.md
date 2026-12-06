# Transactional financial audit outbox

## Guarantee

Critical admin financial actions enqueue an audit event inside the same Sequelize transaction as the business-state change. If the business transaction rolls back, the outbox row rolls back too. The worker then writes the immutable financial audit log and marks the outbox event delivered in one transaction. A unique `financial_audit_logs.outbox_event_id` prevents duplicate materialization.

## Worker behavior

- Starts with the API server and polls every 15 seconds.
- Processes at most 50 due events per batch.
- Locks individual rows with `FOR UPDATE SKIP LOCKED` semantics so multiple instances can safely share the queue.
- Retries failures with exponential backoff, capped at one hour.
- Marks an event FAILED after 10 failed delivery attempts; failed events remain visible in the outbox for operational recovery.
- Only allowlisted metadata is persisted. OTPs, bank account details, recipient codes, API secrets and raw provider payloads are excluded.

## Integration

The transactional enqueue helper requires an active parent transaction. It intentionally refuses to create an event outside that transaction. Initial integrations cover refund requests, supplier payout request/approval/rejection, manual delivery confirmation, and supplier bank destination registration/verification/revocation. Supplier transfer initiation/finalization and provider reconciliation still need transaction-boundary integration; existing controller-level best-effort audit writes remain for those actions.

## Activation and migration

The worker is disabled unless `FINANCIAL_AUDIT_OUTBOX_ENABLED=true`. Keep it disabled while the migration is pending. After applying the migration, set the environment variable to `true` and restart the API. Financial actions that use the transactional enqueue helper require the outbox table to exist; do not deploy those code paths against a database that has not been migrated.

Run `20261207120000-create-financial-audit-outbox.js` only after the application code is complete and the normal migration review is approved. It adds the outbox table and a unique event reference to the audit log table. This migration has not been executed.

## Admin health endpoint

Administrators can inspect queue health at `GET /api/v1/financial-reconciliation/admin/audit-outbox`. The endpoint returns counts by status, the oldest pending event and its age, plus a limited list of recent failed events. It intentionally excludes metadata, IP addresses, user agents, bank information and provider payloads.


## Database-level immutability

Migration `20261207180000-enforce-financial-audit-log-immutability.js` installs a PostgreSQL trigger that rejects UPDATE, DELETE and TRUNCATE statements against `financial_audit_logs`. This protects audit history from ordinary application SQL paths in addition to the Sequelize model hooks. Database superusers and owners can still alter triggers or the underlying schema; this is not a substitute for exporting audit records to a separately controlled append-only system.
