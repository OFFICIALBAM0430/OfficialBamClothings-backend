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

The transactional enqueue helper requires an active parent transaction. It intentionally refuses to create an event outside that transaction. Initial integrations cover refund requests, supplier payout request/approval/rejection, and manual delivery confirmation. Existing post-operation best-effort audit writes remain temporarily for other actions until their transaction boundaries are migrated.

## Migration

Run `20261207120000-create-financial-audit-outbox.js` only after the application code is complete and the normal migration review is approved. It adds the outbox table and a unique event reference to the audit log table. This migration has not been executed.