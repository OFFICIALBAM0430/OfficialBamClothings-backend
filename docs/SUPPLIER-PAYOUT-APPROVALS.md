# Supplier Payout Approval Workflow

## Scope

This phase implements an administrator-controlled supplier payout request and approval workflow. It does **not** initiate Paystack transfers or claim that funds are held in regulated escrow.

Customer checkout payments continue to settle normally to the single OfficialBamClothings company account. Supplier payments are separate company disbursements.

## Eligibility

A payout request can only be created when:

- The order is marked delivered.
- The full 48-hour return window has elapsed.
- The order has an internal merchant release.
- A successful Paystack payment exists in the order currency.
- No refund for the order is in an active or unresolved state.
- The supplier is active.
- Supplier cost and currency were snapshotted on each supplier-fulfilled order item at checkout.
- Aggregate supplier costs do not exceed the order's released merchant-payable amount.

Supplier costs are snapshots. Later edits to a supplier catalogue cost do not rewrite historical order costs. Supplier stock without a configured positive cost in the order currency is not eligible for supplier fulfilment allocation.

## Separation of duties

1. An administrator creates a payout request for one supplier and one order.
2. The request enters `PENDING_APPROVAL`.
3. A different administrator must approve or reject it.
4. Approval rechecks delivery, return-window, payment, supplier and refund conditions.
5. Approval also posts an idempotent ledger reservation from `MERCHANT_PAYABLE_<CURRENCY>` to `SUPPLIER_PAYOUT_PENDING_<CURRENCY>`. This prevents the same available merchant-payable balance from being committed to another use.
6. The payout becomes `APPROVED_AWAITING_TRANSFER`.
7. Rejection records the rejecting administrator and reason. Rejected requests do not reserve funds.
8. If Paystack confirms a customer refund before a supplier bank transfer is sent, any `PENDING_APPROVAL` request is cancelled and any `APPROVED_AWAITING_TRANSFER` payout has its internal reservation returned to merchant payable. Both are marked `CANCELLED_REFUND` in the same database transaction as the refund ledger reversal. Orders with a processed refund are blocked from any later supplier payout approval pending manual financial review.

An administrator cannot approve or reject a request they created.

## Endpoints

All routes require an authenticated `ADMIN` or `SUPER_ADMIN` session.

- `GET /api/v1/supplier-payouts/admin?status=PENDING_APPROVAL&limit=25&offset=0`
- `POST /api/v1/supplier-payouts/admin/orders/:orderId/requests` with `{ "supplier_id": 123 }`
- `POST /api/v1/supplier-payouts/admin/:payoutId/approve` with optional `{ "approval_note": "Reviewed supplier invoice" }`
- `POST /api/v1/supplier-payouts/admin/:payoutId/reject` with `{ "rejection_reason": "Invoice does not match the order" }`

## Important limitations

- No Paystack Transfer Recipient or Transfer API calls are made in this phase.
- `APPROVED_AWAITING_TRANSFER` means internally approved and ledger-reserved; it does not mean a bank transfer has been sent or settled.
- Transfer initiation, provider webhooks, safe retries, reconciliation, bank-account verification and supplier payout statements are a subsequent implementation phase. Once a transfer has actually been initiated, it cannot be treated as an unsent reservation; any refund must follow provider transfer/refund reconciliation and may require supplier recovery.
- The ledger reservation migration and supplier payout migration must be applied only after all code is complete and reviewed.
- No migrations have been executed as part of this work.


## Verified supplier bank destinations and Paystack transfers

Before an approved payout can be transferred, the supplier must have a Paystack bank recipient created from a freshly resolved bank account and independently verified by a different administrator. Only the recipient code, bank details, account name and last four account-number digits are retained; the full account number is not stored.

The payout transfer is a separate explicit admin action. The payout approver cannot initiate the transfer, and a different administrator must finalize a Paystack OTP challenge when one is required. A successful provider event posts the supplier settlement journal. A failed or reversed transfer releases the internal reservation; a reversal after a previously successful transfer first reverses the settlement journal.

Transfer references are unique and persisted before contacting Paystack. If the provider outcome is ambiguous, the payout remains reserved and the same reference must be reconciled. Do not create a new transfer reference or blindly retry an uncertain transfer.

New customer refund requests are blocked while a supplier transfer is initiating, unknown, pending, OTP-required or paid. Approved but unsent payouts can still be cancelled during refund finalization.


## Access control

Supplier payout administration routes require `FINANCE_ADMIN` or `SUPER_ADMIN`. General `ADMIN` accounts do not have access to supplier bank destinations or payout actions. Staff provisioning is controlled separately; see `docs/FINANCE-ADMIN-ROLE.md`.
