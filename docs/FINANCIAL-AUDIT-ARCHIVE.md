# External financial audit archive

## Purpose

financial_audit_logs remains the application audit record. The export outbox mirrors every new audit row into an independently operated archive. A PostgreSQL AFTER INSERT trigger writes the export row in the same transaction as the audit event; existing audit records are backfilled when the migration runs.

This application-side exporter does not itself provide WORM retention. The configured receiver must be a separately administered immutable archive (for example, object storage with Object Lock in compliance mode, or a regulated audit archive service).

## Receiver contract

Configure:

- FINANCIAL_AUDIT_EXPORT_ENABLED=true only after the receiver is provisioned and tested.
- FINANCIAL_AUDIT_SINK_URL: a fixed HTTPS endpoint, not a URL supplied by a request.
- FINANCIAL_AUDIT_SINK_HMAC_SECRET: at least 32 random bytes, shared only with the receiver and stored in both secret managers.

The exporter sends one immutable JSON audit event per POST:

- Idempotency-Key: officialbam-financial-audit-<audit_log_id>.
- X-OBC-Signature: sha256=<hex HMAC-SHA256 of the exact raw request body>.
- X-OBC-Payload-SHA256: SHA-256 digest of the exact raw request body.
- Body: the immutable financial_audit_logs row as JSON.

The exported audit row may contain staff/user identifiers, IP address, user-agent, action/entity metadata and outcome. Treat it as restricted personal/financial operational data: approve the lawful basis, retention period, access policy, cross-border location and processor agreement before enabling export. The sink must not be accessible from the public internet without authentication and must not be shared with general application operators.

The receiver must:

1. Verify the HMAC over the exact raw bytes before parsing or transforming JSON.
2. Verify the payload SHA-256 header.
3. Enforce idempotency. Repeated key + identical digest returns 2xx without creating a duplicate. Repeated key + different digest is rejected and raises a receiver-side security alert.
4. Persist the exact request bytes and metadata to a separately controlled WORM/retention-locked store.
5. Return 2xx only after durable immutable storage is confirmed.
6. Alert its own operator if retention lock, storage, integrity checks or replication fail.
7. Provide a separate read-only audit retrieval and integrity-verification procedure.

Do not point this setting at a normal mutable application endpoint or at the same PostgreSQL instance. Do not use a URL redirect; the exporter rejects redirects.

## Operations

- Apply 20261207220000-create-financial-audit-export-outbox.js before enabling the worker. The migration backfills existing rows and installs the insert trigger.
- Set the two sink secrets in the hosting secret manager, never in Git.
- Test one controlled audit event in a non-production archive first.
- Enable the worker and monitor financial_audit_export_outbox for PENDING, PROCESSING and FAILED counts.
- Investigate FAILED events; finance administrators can request a controlled retry using POST /api/v1/financial-reconciliation/admin/financial-audit-export/:auditLogId/retry after the sink issue is corrected. The retry itself is written to the financial audit log.
- Never delete failed events to hide export gaps.
- Rotate the HMAC secret with an agreed dual-key overlap procedure so the receiver can verify both keys during rotation.
- Periodically compare the count and digest of application audit rows with archive receipts, and perform a restore/retrieval exercise.

The application worker retries transient errors with exponential backoff and stops after 12 attempts. A failed item remains visible for operator reconciliation. The worker uses the audit row ID as the stable idempotency key, so retries never create a new event identity.
