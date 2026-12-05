# Supplier Paystack transfers

## Transfer safety model

Supplier transfers are disabled by default. Set `PAYSTACK_SUPPLIER_TRANSFERS_ENABLED=true` in the server environment only after the Paystack business account, transfer balance, OTP settings, webhook delivery and test-mode reconciliation have been verified. The committed `.env.example` keeps this flag false.

Supplier payout approval is a separate step from bank transfer initiation. A payout must first be eligible, approved by an administrator who did not request it, and reserved in the internal ledger. The supplier must also have an active Paystack recipient independently verified by another administrator.

The administrator who approved the payout cannot initiate the transfer. If Paystack requests OTP, a different administrator from the transfer initiator must submit it.

## Endpoints

All endpoints require ADMIN or SUPER_ADMIN authentication.

| Method | Path | Purpose |
|---|---|---|
| POST | `/api/v1/supplier-payouts/admin/:payoutId/transfer` | Initiate one Paystack transfer from the integration balance |
| POST | `/api/v1/supplier-payouts/admin/:payoutId/finalize-transfer` | Submit Paystack OTP when required |
| POST | `/api/v1/supplier-payouts/admin/:payoutId/reconcile-transfer` | Verify the existing transfer using its original reference |

## State transitions

- `APPROVED_AWAITING_TRANSFER` -> `TRANSFER_INITIATING`
- `TRANSFER_INITIATING` -> `TRANSFER_PENDING`, `TRANSFER_OTP_REQUIRED`, `PAID`, or `TRANSFER_UNKNOWN`
- `TRANSFER_OTP_REQUIRED` -> `TRANSFER_FINALIZING` -> `TRANSFER_PENDING`, `PAID`, or `TRANSFER_UNKNOWN`
- `TRANSFER_PENDING` / `TRANSFER_OTP_REQUIRED` / `TRANSFER_UNKNOWN` -> terminal state after signed webhook or provider reconciliation
- `PAID` -> `TRANSFER_REVERSED` only when Paystack confirms a reversal
- `TRANSFER_FAILED` / `TRANSFER_REVERSED` release the internal payout reservation back to merchant payable
- `PAID` posts the supplier payout settlement journal, reducing the pending supplier payout liability and Paystack clearing asset

## Duplicate and ambiguous requests

Each payout receives one unique Paystack reference before the provider request is made. If the network or provider response is ambiguous, the payout is marked `TRANSFER_UNKNOWN`, remains reserved, and can only be reconciled using that same reference. The API does not create a second reference or blindly resend an ambiguous transfer.

The signed Paystack webhook handles `transfer.success`, `transfer.failed`, and `transfer.reversed`. It validates the stored reference, amount, currency and recipient code when supplied. Duplicate terminal events are idempotent. Every transfer webhook/reconciliation transition locks the associated order before locking the payout row, matching refund requests, refund finalization and merchant-release processing. The payout's order ID and transfer reference are revalidated after the locks are acquired.

## Refund collision protection

New customer refund requests are blocked while a supplier transfer is initiating, unknown, pending, OTP-required, OTP-finalizing or paid. A payout that is still only `APPROVED_AWAITING_TRANSFER` can be cancelled and its internal reservation released as part of refund finalization.

If a provider refund and a supplier transfer race outside these controls, financial reconciliation is required; never manually mark the payout paid or refunded.

## Important operational notes

- Paystack transfers draw from the Paystack integration balance, not directly from the company's bank account.
- A successful Paystack transfer does not necessarily mean instant beneficiary bank credit.
- The transfer feature must be enabled for the registered business and the Paystack balance must cover the transfer amount and fee.
- Test-mode transfers are not evidence that live payouts are enabled.
- No provider call is made merely by approving a payout; an administrator must explicitly call the transfer endpoint.
- Raw account numbers, OTP values, secret keys and full provider payloads are never stored by this module.
- Database migrations remain pending until the user confirms the coding phase is complete.
