# Security and production integration review

**Updated:** 6 December 2026  
**Repository:** OFFICIALBAM0430/OfficialBamClothings-backend  
**Scope:** Source-code and CI review. This is not a penetration test, live provider certification, legal opinion, or production database audit.

## Current controls implemented in the repository

### Identity and access
- Access and refresh tokens use separate secrets, issuer/audience checks and token-use claims.
- Access requests require a matching, unrevoked, unexpired database session.
- Refresh tokens are stored as hashes and rotated; reuse detection revokes the token family.
- Logout and logout-all revoke server-side sessions.
- Roles are loaded from PostgreSQL on each authenticated request.
- Finance operations are restricted to FINANCE_ADMIN and SUPER_ADMIN; general ADMIN access remains read-only where explicitly permitted.
- Finance administrators use RFC 6238 TOTP MFA, AES-256-GCM encrypted secrets, one-time step replay protection, password reauthentication for enrollment and a ten-minute session step-up window.
- Finance MFA endpoints are rate limited using the shared PostgreSQL rate limiter.
- Google sign-in verifies the Google ID token and verified email; public Google sign-in cannot provision privileged finance roles.

### Payments, refunds and ledger
- Paystack initialization is idempotent around the existing payment record. An uncertain initialization remains INITIATION_UNKNOWN and must be reconciled against the same reference.
- Payment verification compares provider reference, amount and currency; mismatches put the order into review.
- A delayed non-success verification cannot downgrade a payment already committed as successful.
- Ledger journals use database transactions, stable account lock order and balanced debit/credit entries.
- Refund amounts are reserved against active and completed refunds; uncertain provider outcomes are not blindly resubmitted.
- Refund completion requires provider confirmation and successful internal ledger reversal.
- Merchant release requires delivery and the configured 48-hour return window.
- Supplier payouts require verified destination and separated request, approval, initiation and OTP-finalization roles. Active/processed refunds block transfer.
- TRANSFER_UNKNOWN retains the payout reservation and requires reconciliation against the original provider reference.
- PAYSTACK_SUPPLIER_TRANSFERS_ENABLED remains false by default.

### Webhooks, queues and notifications
- Paystack and AfterShip signatures are verified against raw request bodies before persistence.
- The durable webhook inbox minimizes payloads, deduplicates exact body hashes, uses leases/row locks and retries.
- The webhook backlog age calculation now measures PENDING/PROCESSING events only; failed items are reported separately.
- Financial audit, in-app notification and Brevo email outboxes use transactional enqueue and retryable workers.
- Queue monitoring reports failed items and pending work older than five minutes.
- Monitoring checks PostgreSQL connectivity, uncertain payment states, refund finalization, supplier transfer exceptions, expired email processing leases and enabled outboxes.
- Finance administrators can reconcile an uncertain Paystack payment against its existing stored reference using a finance-role/MFA-protected endpoint; no replacement reference is created.
- Finance administrators can requeue only FAILED external audit export rows after correcting the sink; the retry action itself is recorded in the financial audit log.
- When PostgreSQL is unavailable, operational alerts can fall back to Brevo using process-local cooldown; normal alerts use shared PostgreSQL lease deduplication.
- Operational alerting is disabled by default and must be enabled only after a verified sender and recipient are configured.

### Audit integrity and archive
- Financial audit rows are protected from ordinary UPDATE/DELETE/TRUNCATE by a PostgreSQL trigger and application model hooks.
- A database trigger writes each new audit row to financial_audit_export_outbox in the same transaction and the migration backfills existing audit rows.
- The exporter sends exact JSON payloads over HTTPS with HMAC-SHA256, payload digest and stable idempotency key. It rejects HTTP URLs, literal IP hosts and redirects.
- The external receiver must be a separately administered WORM/retention-locked service. The repository does not provision that receiver and the archive worker remains disabled until its URL, HMAC secret, receiver durability and idempotency are independently verified.
- GET /api/v1/financial-reconciliation/admin/financial-audit-export exposes export queue health to authorized admins with the existing finance step-up guard.

### Platform and dependencies
- Helmet, restricted CORS, request body limits and production PostgreSQL TLS verification are configured.
- Production shared rate limiting uses PostgreSQL counters with HMAC-hashed client keys.
- Trust proxy is explicitly configurable and must match the hosting topology.
- CI installs dependencies, runs npm audit, applies migrations to disposable PostgreSQL and runs Jest/integration suites.
- No real credentials belong in source control; .env.example contains placeholders only.

## New operational artefacts

- docs/FINANCIAL-AUDIT-ARCHIVE.md — external WORM receiver contract, HMAC and idempotency requirements.
- docs/DATABASE-BACKUP-RESTORE.md — encrypted backup, isolated restore drill and financial integrity checks.
- docs/INCIDENT-RESPONSE-RUNBOOK.md — incident roles, first-response controls, payment/refund/transfer reconciliation and recovery.
- docs/PRODUCTION-READINESS-CHECKLIST.md — production release gates.
- docs/OUTBOX-DEPLOYMENT-CHECKLIST.md — migration order and worker enablement sequence.

## Remaining external production gates

These cannot be completed safely by committing code alone:

1. Apply reviewed Sequelize migrations to the intended production database after a verified backup and restore drill.
2. Configure and verify the external WORM archive receiver; then configure FINANCIAL_AUDIT_SINK_URL and FINANCIAL_AUDIT_SINK_HMAC_SECRET in the hosting secret manager.
3. Configure Brevo sender/API key and operations recipient in the hosting secret manager; send a controlled test alert and verify delivery.
4. Configure production DATABASE_URL, JWT_ACCESS_SECRET, JWT_REFRESH_SECRET, RATE_LIMIT_KEY_SECRET, ADMIN_MFA_ENCRYPTION_KEY, TRUST_PROXY, Google OAuth, Paystack and AfterShip secrets.
5. Configure managed PostgreSQL backups/PITR, immutable off-account backup retention and complete a successful isolated restore drill with recorded RPO/RTO.
6. Complete Paystack test-mode end-to-end checkout, webhook, refund, reversal and supplier transfer verification.
7. Provision finance staff through the controlled process, enroll MFA and verify independent approval controls.
8. Obtain finance, legal and payment-provider sign-off for the funds flow and supplier payout structure.
9. Complete an independent penetration test and production access review.
10. Keep supplier bank transfers disabled until every payout gate is signed off.

## Important funds-flow limitation

Paystack settlement to the OfficialBamClothings company account plus an internal ledger is not regulated escrow and is not a segregated trust account. The application must not market or represent it as regulated escrow. Obtain qualified legal and payment-provider confirmation before launch.

## Deployment safety

The following remain false until the matching migrations, provider configuration and controlled tests are complete:

~~~env
OPERATIONAL_ALERTS_ENABLED=false
FINANCIAL_AUDIT_EXPORT_ENABLED=false
FINANCIAL_AUDIT_OUTBOX_ENABLED=false
NOTIFICATION_OUTBOX_ENABLED=false
EMAIL_NOTIFICATION_OUTBOX_ENABLED=false
WEBHOOK_INBOX_ENABLED=false
PAYSTACK_SUPPLIER_TRANSFERS_ENABLED=false
~~~

Do not run migrations against production as part of a code-only change. Do not claim a live provider integration, immutable archive, backup recovery capability or supplier transfer has been verified until the external service has been configured and tested.
