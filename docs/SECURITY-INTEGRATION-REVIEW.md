# Security and Integration Review

**Review date:** 6 December 2026  
**Repository:** `OFFICIALBAM0430/OfficialBamClothings-backend`  
**Branch:** `main`  
**Review type:** Static source review with targeted regression tests; not a penetration test or production database assessment.

## Executive summary

The review traced authentication/session handling, role authorization, Paystack checkout and webhooks, ledger posting, stock reservations, refunds, merchant release, supplier payout approvals/transfers, AfterShip tracking, and notification outboxes.

Three correctness/security issues were confirmed and fixed during this review:

1. Concurrent or repeated checkout initialization could create a second Paystack reference while the first initialization was still in progress or had an ambiguous network outcome.
2. Manual stock receipt used a read-modify-write operation without locking an existing inventory row, allowing concurrent receipts to overwrite one another.
3. A delayed non-success Paystack verification response could overwrite a payment that another request had already committed as successful.

The fixes are covered by regression tests. The latest GitHub Actions run reported 20 test suites and 97 tests passing, and `npm audit --audit-level=low` reported zero vulnerabilities.

## Changes made

### 1. Paystack initialization reference protection

**File:** `src/services/paystack.service.js`

- Existing `INITIATING`, `INITIATION_UNKNOWN`, and `PENDING` payments are now considered before creating a new payment.
- A valid pending authorization URL is reused.
- An initialization still in progress returns HTTP 409 rather than creating another provider reference.
- An ambiguous provider/network outcome is stored as `INITIATION_UNKNOWN`; the customer is told not to retry blindly.
- A malformed/incomplete successful provider response is also held as `INITIATION_UNKNOWN`.
- Definitive provider rejections can still be recorded as `INITIATION_FAILED`.

**Safety note:** An unknown initialization is deliberately blocked pending reconciliation. This favors avoiding duplicate customer charges over automatically retrying a potentially accepted request.

### 2. Stock receipt row locking

**File:** `src/services/inventory.service.js`

- The inventory row returned by `findOrCreate` is now reloaded using `SELECT ... FOR UPDATE` semantics before quantity is read and changed.
- Stock receipt and adjustment arithmetic now rejects values outside JavaScript's safe integer range.

### 3. Monotonic Paystack payment state

**File:** `src/services/paystack.service.js`

- Non-success provider verification results now lock the payment and order before updating local payment state.
- A stale pending/failed response cannot downgrade a payment already stored as `SUCCESS`.
- A payment already marked `AMOUNT_MISMATCH` remains in manual review rather than being overwritten by a later non-success response.

### Regression tests added

- `src/tests/paystack.service.test.js`
- `src/tests/inventory.service.test.js`

## Controls confirmed in the reviewed source

### Authentication and authorization

- Access and refresh tokens use separate secrets, issuer/audience checks, and token-use claims.
- Access requests require a matching, unrevoked database session.
- Refresh tokens are stored as hashes; rotation and reuse detection are implemented.
- Logout and logout-all revoke server-side sessions.
- Current roles are loaded from the database for each authenticated request.
- Admin and supplier-finance routes apply admin-role middleware at the router level.
- Public Google sign-in verifies the Google ID token signature, issuer, audience, expiry, and verified email; privileged staff accounts cannot use the public Google sign-in path.
- Customer account creation assigns the CUSTOMER role rather than accepting a role from the request.

### Payments and ledger

- Checkout amounts are calculated server-side from stored order and quote data.
- Paystack payment verification compares reference, amount, and currency before posting capture.
- Paystack webhook routes receive the raw request body before JSON parsing; signatures are checked using HMAC and constant-time comparison.
- Ledger journals require balanced debit/credit entries and use unique reference keys.
- Ledger operations use database transactions and stable account lock ordering.
- Payment capture posting is idempotent by journal reference.
- Supplier transfers are behind `PAYSTACK_SUPPLIER_TRANSFERS_ENABLED=false` by default.

### Refunds and supplier payouts

- Refund amounts are checked against prior active and processed refunds.
- Ambiguous refund provider outcomes are held for reconciliation instead of blindly resubmitted.
- Refund finalization updates the ledger and order state in a database transaction.
- Merchant release waits until delivery and the configured 48-hour return period has elapsed, and checks for active refunds.
- Supplier payout approval reserves internal payable balance and separates request creation from approval.
- The payout requester cannot approve their own request.
- The payout approver cannot initiate the transfer; the transfer initiator cannot finalize the OTP step.
- Supplier bank destinations store only the account-number last four digits locally; the full account number is sent to Paystack for resolution/recipient creation and is not stored in the destination model.
- Ambiguous transfer outcomes retain the reservation and require reconciliation against the same reference.

### Shipping and notifications

- AfterShip webhooks validate an HMAC over the raw body.
- Customer tracking reads enforce order ownership; admin reads are separately permitted.
- Raw provider tracking payloads are not returned in the customer tracking response.
- Notification and email outbox writes are tied to the parent business transaction and use deduplication keys.
- Outbox workers use row locks/skip-locked claiming and retry limits.
- Shipment email preferences affect optional shipping emails, not essential transactional emails.

### Runtime and dependencies

- Helmet is enabled.
- CORS is restricted to the configured frontend origin (with a localhost development fallback).
- JSON request bodies have a 1 MB limit; webhook bodies have dedicated limits.
- Production PostgreSQL connections require SSL with certificate verification.
- `.env` and environment-specific files are ignored by Git; `.env.example` contains placeholders only.
- CI runs dependency installation, npm audit, and the Jest suite.

## Remaining production gates and risks

These are not all code defects; they are items that must be addressed or explicitly accepted before production launch.

| Priority | Item | Required action |
|---|---|---|
| Critical | Database migrations have not yet been run | Apply migrations only after code freeze and a verified database backup; follow `docs/OUTBOX-DEPLOYMENT-CHECKLIST.md` and verify every table/index. |
| High | `INITIATION_UNKNOWN` payment reconciliation is intentionally manual | Add an admin reconciliation workflow that verifies the stored Paystack reference and amount/currency before allowing a new attempt. Never create a new reference just because the first request timed out. |
| High | Rate limiting currently uses the default in-memory store | Use a shared store (for example Redis) before running multiple API instances. Configure Express proxy trust only for the actual hosting proxy topology. |
| High | Webhook events do not have a dedicated durable provider-event inbox | Consider a provider event inbox with unique provider event IDs, raw-body hash, received/processed timestamps, and replay-safe processing for Paystack and AfterShip. Current business-state and ledger idempotency mitigate many duplicate deliveries, but an event inbox improves forensic traceability. |
| High | Financial audit immutability is enforced by application/model hooks | For stronger tamper resistance, export audit events to a separately controlled append-only store or external log service. Database owners can bypass ORM hooks. |
| High | Internal order escrow is a ledger liability, not regulated or segregated escrow | Do not describe customer funds as held in regulated escrow. Confirm the legal/payment structure with the payment provider and qualified counsel before launch. |
| High | Actual supplier bank transfers are not production-enabled | Keep `PAYSTACK_SUPPLIER_TRANSFERS_ENABLED=false` until test-mode end-to-end checks, provider configuration, reconciliation procedures, admin separation, and finance sign-off are complete. |
| Medium | Unit tests do not replace PostgreSQL concurrency/integration tests | Add integration tests against a disposable PostgreSQL instance for concurrent order creation, stock receipts/reservations, payment verification races, refund/release races, and outbox workers. |
| Medium | Multi-instance background worker behavior needs deployment validation | Confirm job scheduling and worker topology on the hosting platform; ensure only intended workers are enabled and monitor queue age/failures. |
| Medium | Admin financial actions are broadly available to ADMIN and SUPER_ADMIN roles | Consider narrower finance-specific roles/permissions and require MFA/step-up authentication for bank destination changes, refunds, and transfer operations. |
| Medium | Operational alerting is not part of the application test suite | Alert on outbox failures/age, payment-review orders, unknown provider outcomes, payout transfer unknown states, repeated webhook failures, and database connectivity issues. |

## Deployment configuration that must remain guarded

Keep these flags false until their required migrations have been applied and the relevant operational checks are complete:

```env
FINANCIAL_AUDIT_OUTBOX_ENABLED=false
NOTIFICATION_OUTBOX_ENABLED=false
EMAIL_NOTIFICATION_OUTBOX_ENABLED=false
PAYSTACK_SUPPLIER_TRANSFERS_ENABLED=false
```

Do not enable a worker before its tables and indexes exist. Do not run migrations against production without a backup and a reviewed deployment plan.

## Verification recorded

- GitHub Actions: all jobs passed on the latest reviewed commit.
- Jest: **20 suites passed, 97 tests passed**.
- npm audit: **0 vulnerabilities**.
- No database migrations were executed as part of this review.
- No production email was sent as part of this review.
- No live Paystack payment or supplier transfer was initiated as part of this review.

## Review limitations

This review inspected source code and CI results. It did not execute authenticated penetration tests, test against a live Paystack/AfterShip account, inspect hosting secrets or provider dashboards, validate production database constraints, or assess legal/regulatory compliance. Those checks remain separate pre-launch requirements.


## Follow-up implementation (6 December 2026)

The webhook inbox, PostgreSQL-backed shared rate limiting, database audit immutability, and a disposable-PostgreSQL CI job were added after the initial review:

- `WEBHOOK_INBOX_ENABLED=false` keeps the inbox worker off until the webhook inbox migration is applied. When enabled, signature-verified Paystack and AfterShip events are minimized, durably stored, deduplicated by exact raw-body hash, and processed asynchronously with row locks, leases and retries.
- `GET /api/v1/financial-reconciliation/admin/webhook-inbox` reports provider/status counts and the oldest pending event.
- Production rate-limit counters are stored in PostgreSQL using HMAC-hashed client keys. Development/test continue to use the in-memory store.
- `RATE_LIMIT_KEY_SECRET` and hosting-specific `TRUST_PROXY` configuration are required production setup items.
- Migration `20261207180000-enforce-financial-audit-log-immutability.js` blocks ordinary SQL UPDATE, DELETE and TRUNCATE statements on financial audit logs.
- CI now provisions PostgreSQL 16, applies all migrations to a disposable database, then runs integration checks for webhook deduplication, concurrent shared rate-limit increments and audit-log immutability.

These additions are committed but remain un-applied to any user database. Keep `WEBHOOK_INBOX_ENABLED=false` until the schema migration is run. The production rate-limit store is activated automatically only under `NODE_ENV=production`; therefore its migration must also be applied before deploying production traffic with this release.


### Least-privilege finance access

Migration `20261207190000-add-finance-admin-role.js` adds `FINANCE_ADMIN`. Refund and supplier payout/bank-destination routes now require `FINANCE_ADMIN` or `SUPER_ADMIN`; general `ADMIN` no longer has those privileges. Financial reconciliation read endpoints allow ADMIN, FINANCE_ADMIN and SUPER_ADMIN. FINANCE_ADMIN is excluded from general user administration, and the customer account-status endpoint cannot manage finance staff. The role is provisioned only through a controlled staff process.

MFA/step-up authentication is not implemented by this role migration. It remains a production gate and must be supplied by the organization's identity provider or a dedicated admin authentication layer before finance staff receive production access.
