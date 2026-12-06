# Admin Financial Reconciliation API

All endpoints require an authenticated `ADMIN`, `FINANCE_ADMIN` or `SUPER_ADMIN` account. The finance role has access only to financial reconciliation and finance routes.

## Summary

`GET /api/v1/financial-reconciliation/admin/summary`

Optional query parameters:

- `from`: inclusive ISO-8601 date/time
- `to`: inclusive ISO-8601 date/time
- `currency`: three-letter currency code, e.g. `NGN`

Returns successful payment totals, refund totals grouped by currency and status, internal merchant releases, and net ledger movement per account for the selected period. Monetary values are returned as integer minor-unit strings to avoid JavaScript integer precision loss.

## Ledger transactions

`GET /api/v1/financial-reconciliation/admin/ledger-transactions`

Supports the same date and currency filters, plus:

- `page`: page number (default 1)
- `limit`: page size (default 25, maximum 100)

Returns posted ledger journal entries with account codes and debit/credit direction.

## Important settlement distinction

These endpoints report records stored by OfficialBamClothings. They do not query or confirm Paystack bank settlements, bank statement deposits, or payout timing. Paystack automatic settlement to the single company account is managed separately in the Paystack Dashboard. Internal merchant releases are ledger movements to merchant payable; they are not bank transfers or evidence that funds are held by Paystack.

Supplier invoices and supplier payments remain separate company expenses. Customer checkout payments are not split between suppliers.

## Operational financial exceptions

`GET /api/v1/financial-reconciliation/admin/exceptions`

Returns a bounded operational exception queue for administrators. It includes:
- Refunds in `INITIATION_UNKNOWN` or `NEEDS_ATTENTION`, plus provider-confirmed `processed` refunds still locally `PROCESSING` for more than 10 minutes.
- Supplier payouts in `TRANSFER_UNKNOWN`, plus `TRANSFER_INITIATING`, `TRANSFER_FINALIZING`, or `TRANSFER_PENDING` states unchanged for more than 15 minutes.

The response includes counts, severity, internal record IDs, order/supplier IDs, amount in minor units, currency, status and age. It deliberately excludes bank account details, OTPs, API secrets and raw provider payloads. The endpoint is a read-only alert queue: it does not retry, reconcile, initiate refunds or transfer money. Administrators must use the relevant refund or supplier-payout reconciliation endpoint and investigate ledger balance discrepancies before taking action. Thresholds are operational starting points and should be tuned against actual provider response behaviour.

## Combined admin dashboard

`GET /api/v1/financial-reconciliation/admin/dashboard`

Returns a read-only aggregation for the frontend admin financial operations screen:
- Existing financial summary (all available currencies)
- Current operational refund and supplier-transfer exceptions
- Up to 20 recent supplier payout records and status counts for those recent records
- Up to 20 recent internal merchant release records
- Up to 20 recent refund reconciliation audit events

All monetary amounts are integer minor-unit strings. The response omits supplier bank destination details, transfer codes, OTPs and raw provider payloads. The endpoint does not perform any financial action. The summary and exception sections retain their documented limitations; in particular, internal ledger releases are not bank settlement confirmations.

## Financial audit trail

`GET /api/v1/financial-reconciliation/admin/audit-logs`

ADMIN and SUPER_ADMIN can inspect a paginated, read-only audit history. Optional filters: `page`, `limit` (maximum 100), `action`, `entity_type`, `entity_id`, `admin_user_id`, `from`, and `to`.

The audit log records successful admin operations involving refunds, supplier payout requests/approvals/rejections, supplier transfer initiation/finalization/reconciliation, supplier bank destination registration/verification/revocation, and manual order delivery confirmation. Both successful actions and failed attempts are recorded with the administrator, action, entity, outcome, timestamp, request IP and user-agent. Failure metadata uses a generic HTTP/internal error code and excludes raw exception messages.

Metadata is allowlisted. OTPs, account numbers, recipient codes, transfer codes, API keys, raw provider payloads and customer bank details are never included. Audit rows are append-only: Sequelize model hooks reject row updates and deletes, and the API exposes no update/delete operation. Database-owner access can still alter records, so production deployments should restrict database credentials and consider external immutable log export. Audit writes are secondary best-effort writes; failures are logged by the server and must be monitored.


## Webhook inbox operations

`GET /api/v1/financial-reconciliation/admin/webhook-inbox`

Returns Paystack and AfterShip event counts grouped by provider and processing status, the oldest pending/failed event with age and attempt count, and up to 20 recent failed event summaries. It does not expose webhook payloads, payment references, customer contact data or secrets. Events retry automatically with backoff up to the configured attempt limit; terminal failures require investigation against the provider dashboard and internal payment/shipment state before any manual recovery.


## Payment provider reconciliation

Finance administrators and super administrators can reconcile an uncertain payment using its existing stored Paystack reference:

- `POST /api/v1/financial-reconciliation/admin/payments/:reference/reconcile`
- Requires `FINANCE_ADMIN` or `SUPER_ADMIN` and a recent MFA step-up.
- Calls Paystack verification for the existing reference and compares the provider reference, amount and currency with the stored payment.
- A successful provider result posts/reuses the idempotent ledger journal and updates the order through the existing payment service.
- Amount/reference/currency mismatch remains in manual review. Provider timeouts do not create a new payment reference.
- Every attempt is written to the financial audit log and then to the external audit export outbox when that migration is applied.

Never generate a replacement reference for an `INITIATION_UNKNOWN` payment. Resolve the original provider reference first.


## External audit archive recovery

- `GET /api/v1/financial-reconciliation/admin/financial-audit-export` reports counts, oldest pending age and the latest failed audit log IDs with sanitized error codes.
- `POST /api/v1/financial-reconciliation/admin/financial-audit-export/:auditLogId/retry` requeues only a FAILED export row. It resets the retry counter and records the administrator action in the financial audit log.
- Both endpoints require FINANCE_ADMIN or SUPER_ADMIN and recent MFA. Fix the archive receiver/configuration before retrying; do not use repeated retries to hide a persistent receiver outage.
