# Production Readiness Checklist

This checklist is the release gate for OfficialBamClothings. Source code and CI passing do not mean production is ready until the database, provider dashboards, environment variables, operational ownership and finance controls are verified.

## 1. Code and CI

- [ ] Review the latest GitHub Actions run on the exact commit intended for deployment.
- [ ] Confirm dependency audit reports zero known vulnerabilities.
- [ ] Confirm Jest unit tests and PostgreSQL integration tests pass.
- [ ] Confirm the disposable PostgreSQL job applies every pending migration successfully.
- [ ] Review `docs/SECURITY-INTEGRATION-REVIEW.md` and this checklist.

## 2. Database migration release

- [ ] Confirm the production `DATABASE_URL` points to the intended PostgreSQL database.
- [ ] Take a database backup and verify that restoration is possible.
- [ ] Schedule a maintenance/release window and identify the rollback owner.
- [ ] Deploy the reviewed code with all new worker flags disabled.
- [ ] Run `npx sequelize-cli db:migrate` once against the intended database.
- [ ] Verify `SequelizeMeta` records the expected migrations.
- [ ] Verify webhook, rate-limit, audit, notification and email tables/indexes exist.
- [ ] Verify the financial audit immutability trigger exists and blocks UPDATE/DELETE/TRUNCATE.
- [ ] Verify all model checks and health endpoints after migration.
- [ ] Verify GET /api/v1/financial-reconciliation/admin/financial-audit-export reports the external archive queue state.

Do not use `db:migrate:undo:all`. Do not manually reorder migration files. Use `docs/OUTBOX-DEPLOYMENT-CHECKLIST.md` for the exact outbox/webhook/rate-limit migration dependencies.

## 3. Required production environment

Configure values in the hosting provider's secret manager, not in GitHub source files:

- [ ] `DATABASE_URL` — production PostgreSQL connection with SSL verification.
- [ ] `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET` — separate strong random secrets.
- [ ] `RATE_LIMIT_KEY_SECRET` — strong random secret used to HMAC client keys.
- [ ] `TRUST_PROXY` — exact trusted proxy configuration confirmed for the hosting topology; never blindly trust arbitrary forwarded headers.
- [ ] `FRONTEND_URL` — exact production frontend origin.
- [ ] Google OAuth Client ID restricted to approved frontend origins.
- [ ] Brevo API key and verified sender.
- [ ] Paystack secret key and webhook signing configuration.
- [ ] AfterShip API key and webhook signing secret.
- [ ] `PAYSTACK_SUPPORTED_CURRENCIES` limited to currencies actually supported by the configured Paystack account.

Rotate any secret that has ever been committed, pasted into chat, exposed in logs, or shared outside the secret manager.

## 4. Worker and transfer feature flags

Initially keep all flags false:

```env
OPERATIONAL_ALERTS_ENABLED=false
FINANCIAL_AUDIT_EXPORT_ENABLED=false
FINANCIAL_AUDIT_OUTBOX_ENABLED=false
NOTIFICATION_OUTBOX_ENABLED=false
EMAIL_NOTIFICATION_OUTBOX_ENABLED=false
WEBHOOK_INBOX_ENABLED=false
PAYSTACK_SUPPLIER_TRANSFERS_ENABLED=false
```

After successful migration and schema verification:

- [ ] Enable the financial audit outbox worker and verify queue delivery.
- [ ] Enable the in-app notification outbox worker and verify customer notification delivery.
- [ ] Enable the Brevo email outbox worker and verify a controlled test email.
- [ ] Enable the webhook inbox and verify Paystack/AfterShip events are durably received and processed.
- [ ] Confirm admin health endpoints show no growing pending queues or unexplained failures.
- [ ] Keep supplier transfers disabled until the full transfer readiness checklist below is signed off.

## 5. Payment and webhook verification

- [ ] Use Paystack test mode to verify initialization, callback verification and signed `charge.success` processing.
- [ ] Replay the same signed webhook body and confirm it does not duplicate a ledger posting or state transition.
- [ ] Verify the webhook inbox persists only allowlisted payload fields.
- [ ] Confirm unknown payment initialization outcomes cannot create a second provider reference.
- [ ] Verify finance-only POST /api/v1/financial-reconciliation/admin/payments/:reference/reconcile resolves the original provider reference and requires recent MFA.
- [ ] Test invalid signatures, malformed JSON, delayed events and provider retry behavior.
- [ ] Test refund and transfer events in test mode; verify signed event names override stale data status.
- [ ] Confirm failed inbox events are visible to administrators and have an assigned recovery process.

## 6. Inventory, orders and refunds

- [ ] Run concurrent order creation and stock reservation tests against PostgreSQL.
- [ ] Verify own inventory is allocated before supplier fulfilment where configured.
- [ ] Verify reservation expiry releases held stock.
- [ ] Verify duplicate checkout requests do not create duplicate orders or payment references.
- [ ] Verify refund amount limits under concurrent refund requests.
- [ ] Verify merchant release waits for delivery and the complete 48-hour return window.
- [ ] Verify active/processed refunds block supplier payout initiation.

## 7. Supplier payout safety

- [ ] Confirm supplier bank destinations are independently registered and verified.
- [ ] Confirm payout requester, approver, transfer initiator and OTP finalizer separation.
- [ ] Confirm supplier payout is not possible before order delivery and 48-hour return window completion.
- [ ] Confirm ambiguous Paystack transfer responses retain the reservation and require same-reference reconciliation.
- [ ] Test transfer status webhooks and reversals in Paystack test mode.
- [ ] Confirm finance staff have documented reconciliation and escalation procedures.
- [ ] Obtain finance, legal and payment-provider approval before enabling real transfers.

Keep `PAYSTACK_SUPPLIER_TRANSFERS_ENABLED=false` until every item above is complete. Customer checkout settlement to the company's Paystack settlement account is not regulated escrow. The internal ledger is not a segregated bank account or regulated escrow service.

## 8. Security and operations

- [ ] Verify production CORS allows only the approved frontend origin.
- [ ] Verify global and authentication rate limits are shared across app instances using PostgreSQL.
- [ ] Confirm reverse-proxy trust configuration by checking observed client IPs in a controlled environment.
- [ ] Confirm logs do not include authorization headers, OTPs, secrets, bank account numbers or raw provider payloads.
- [ ] Configure `OPERATIONAL_ALERT_EMAIL` and enable `OPERATIONAL_ALERTS_ENABLED=true` only after verifying Brevo delivery to the operations owner.
- [ ] Verify email alerts for webhook inbox worker failures and financial-audit, in-app-notification and customer-email outbox worker failures.
- [ ] Verify 60-second queue monitoring alerts for failed items and pending items older than five minutes; checks run only for workers whose feature flags are enabled.
- [ ] Apply `20261207210000-create-operational-alert-states.js` before enabling operational alerts; this provides atomic database-backed cooldown/lease control across application instances.
- [ ] Apply `20261207220000-create-financial-audit-export-outbox.js`; it creates a database-triggered export outbox and backfills existing audit records.
- [ ] Configure a separately administered HTTPS WORM-capable audit receiver, verify HMAC/idempotency behavior, then enable `FINANCIAL_AUDIT_EXPORT_ENABLED=true`.
- [ ] Confirm external archive export health has no growing backlog or failed records; verify a FAILED row can be requeued by a finance administrator with MFA and an audit record; keep the archive feature disabled until the receiver is independently tested.
- [ ] Verify 60-second monitoring for PostgreSQL connectivity, payment initialization uncertainty/amount mismatch, unresolved refund finalization, ambiguous supplier transfers, and all enabled outbox queues.
- [ ] Provision finance staff with the restricted `FINANCE_ADMIN` role through the controlled staff process; general `ADMIN` accounts cannot access refund or supplier payout routes.
- [ ] Store `ADMIN_MFA_ENCRYPTION_KEY` in the production secret manager; finance administrators must enroll TOTP MFA and complete the ten-minute step-up flow before finance access is granted.
- [ ] Export financial audit records to a separately controlled append-only system for stronger tamper resistance.
- [ ] Configure managed PostgreSQL backups/PITR and complete an isolated restore drill using docs/DATABASE-BACKUP-RESTORE.md.
- [ ] Train on and assign owners for docs/INCIDENT-RESPONSE-RUNBOOK.md.
- [ ] Complete the external WORM receiver contract in docs/FINANCIAL-AUDIT-ARCHIVE.md before enabling archive export.
- [ ] Perform an external security assessment before processing significant customer volume.

## 9. Final go-live sign-off

Record named owners and dates outside this repository for:

- Engineering release approval
- Database migration and restore approval
- Finance reconciliation approval
- Payment-provider test sign-off
- Security review
- Customer support and refund operations
- Legal/regulatory review of funds flow and supplier payouts

Do not treat a passing CI workflow as a substitute for these production checks.
