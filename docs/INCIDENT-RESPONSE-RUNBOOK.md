# Incident response runbook

## Roles

Assign an incident commander, engineering lead, finance approver and customer-support lead for each production incident. Record UTC start time, severity, affected systems, decisions, evidence locations and action owners in the restricted incident record.

## Severity guide

- **SEV-1:** suspected credential compromise, unauthorized money movement, ledger corruption, customer payment exposure, or production database loss.
- **SEV-2:** payment/refund/transfer outcome unknown, widespread checkout failure, sustained queue backlog, or webhook processing outage.
- **SEV-3:** isolated customer notification failures, a bounded worker failure, or a recoverable integration degradation.

Escalate immediately when impact is unclear and funds or personal data may be affected.

## First 15 minutes

1. Open an incident record and appoint the incident commander.
2. Preserve application, database, hosting, Paystack, Brevo, Google OAuth and carrier-provider logs. Restrict access; do not paste secrets or customer data into chat.
3. If supplier payout integrity is uncertain, set PAYSTACK_SUPPLIER_TRANSFERS_ENABLED=false in the hosting secret manager and verify no transfer worker can initiate a new payment.
4. If payment credentials are suspected compromised, coordinate with Paystack to restrict/rotate the secret and webhook configuration. Keep customer checkout disabled only if the incident commander and finance owner determine that safe verification cannot continue.
5. If JWT/session signing secrets are compromised, rotate access and refresh secrets, invalidate sessions as appropriate, and require affected staff to reauthenticate.
6. If Brevo is compromised, revoke/rotate the API key and verify sender configuration. Do not disable database outage alerts without an alternative paging path.
7. If the database is unavailable, preserve provider records and use the database-independent operational alert fallback; do not attempt writes or migrations until connectivity is restored.
8. If audit integrity is in question, preserve database snapshots and external WORM archive receipts before remediation.

## Payment and refund incidents

- Never create a second Paystack reference because the first initialization or refund request timed out.
- For INITIATION_UNKNOWN, AMOUNT_MISMATCH or review-required payments, reconcile the existing provider reference, amount, currency and order against Paystack.
- For refunds in INITIATION_UNKNOWN, NEEDS_ATTENTION or stale PROCESSING, query the provider using the existing refund reference and follow the controlled reconciliation endpoint/runbook.
- Do not mark a refund complete until provider outcome and internal ledger reversal are both confirmed.
- Keep funds reserved while provider status is ambiguous. Do not manually issue a second refund.

## Supplier transfer incidents

- Treat TRANSFER_UNKNOWN as a critical funds incident.
- Retain the payout reservation. Reconcile the exact stored transfer reference with Paystack.
- Never retry with a new reference while the prior transfer may have succeeded.
- Require an independent finance approver and a separate initiator/finalizer as documented in the supplier payout controls.
- Keep live supplier transfers disabled until the incident is resolved and finance explicitly signs off.

## Queue and webhook incidents

- Inspect the relevant admin health endpoint and queue state; identify age, attempts and last sanitized error code.
- Preserve failed webhook payload references and verify signatures/provider records before replay.
- Replay only through the idempotent inbox/service path. Never delete failed rows to clear an alert.
- For email failures, distinguish provider rejection from an accepted email whose local acknowledgement was lost; avoid duplicate sends where provider idempotency is unavailable.

## Recovery and closure

1. Record root cause, customer/funds impact and the exact affected references in the restricted incident record.
2. Reconcile Paystack settlement, successful charges, refunds, transfers and ledger entries. Internal ledger balances are not proof of bank settlement.
3. Restore from verified backup/PITR only under the database restore runbook.
4. Confirm queues are draining, webhook signatures validate, alert delivery works, and the external audit archive has no unexplained gaps.
5. Rotate affected secrets, review access, and capture audit evidence.
6. Obtain engineering and finance approval before re-enabling any payment or supplier-transfer capability.
7. Complete a post-incident review with corrective actions, owners and due dates.

## Non-negotiable rules

- Never expose credentials, OTPs, bank details, authorization headers or raw customer/provider payloads in logs or incident chat.
- Never mutate or delete financial audit records to conceal an incident.
- Never infer a successful transfer/refund from a timeout or an internal status alone.
- Never enable live supplier transfers solely because tests pass.
