# Durable Webhook Inbox

Paystack and AfterShip webhooks are signature-verified against the exact raw request bytes before this inbox is used.

## Behavior

- Each received event is keyed by SHA-256 of its exact raw request body and uniquely constrained by provider + event key.
- Exact duplicate deliveries resolve to the same row.
- Only allowlisted provider fields are persisted. Customer email, bank account details, recipient addresses and unrelated provider payload fields are excluded.
- The API acknowledges a valid event after it is durably stored. Domain processing happens asynchronously.
- Workers claim rows using database row locks and `SKIP LOCKED`, with a five-minute processing lease with a per-claim UUID lock token so stale workers cannot overwrite a newer claim.
- Failed events retry with exponential backoff, up to 12 attempts. Operational status records only the error class, not raw provider errors or payloads.
- Existing domain services remain responsible for financial validation, ledger idempotency, state transitions and shipment checkpoint deduplication.

## Enablement

Apply the webhook inbox migration before setting:

```env
WEBHOOK_INBOX_ENABLED=true
```

When the flag is false, the existing synchronous webhook path remains active. This permits code deployment before the schema migration, without accepting events that cannot be persisted.

## Operational checks

The worker is enabled only when the flag is true. Monitor the webhook inbox health endpoint for PENDING, PROCESSING, PROCESSED and FAILED counts. Failed events must be investigated and replayed only after confirming the corresponding domain operation is idempotent.

The inbox stores a minimized allowlisted payload, not the original raw body. The payload hash is retained for deduplication and forensic correlation.
