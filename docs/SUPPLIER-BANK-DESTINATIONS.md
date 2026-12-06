# Supplier Paystack bank destinations

## Scope

This module registers and verifies a supplier's Nigerian NGN bank destination with Paystack. It does not initiate supplier transfers.

The supplier payout destination record stores:
- Paystack recipient code
- Account holder name returned by Paystack
- Bank name and bank code
- Currency
- Last four account-number digits only
- Registration, verification and revocation administrator IDs and timestamps

The raw account number is sent to Paystack for resolution and recipient creation, but is not persisted in this application database or included in API responses or audit notes.

## Administrator endpoints

All routes require an authenticated ADMIN or SUPER_ADMIN.

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/v1/supplier-payouts/admin/banks?currency=NGN` | Retrieve Paystack's active bank list |
| POST | `/api/v1/supplier-payouts/admin/suppliers/:supplierId/bank-account/resolve` | Resolve an account and return the account name plus masked number |
| POST | `/api/v1/supplier-payouts/admin/suppliers/:supplierId/bank-account/recipients` | Re-resolve, compare the administrator-confirmed name and create a Paystack recipient |
| GET | `/api/v1/supplier-payouts/admin/bank-destinations` | List destinations; supports status, supplier_id, limit and offset |
| POST | `/api/v1/supplier-payouts/admin/bank-destinations/:destinationId/verify` | Independently verify a pending destination |
| POST | `/api/v1/supplier-payouts/admin/bank-destinations/:destinationId/revoke` | Revoke a pending or active destination with a reason |

## Registration flow

1. Admin retrieves the bank list.
2. Admin submits supplier ID, 10-digit account number and bank code to the resolve endpoint.
3. UI displays Paystack's resolved account name and masked account number to the administrator for confirmation with the supplier.
4. Admin submits the same details plus `confirmed_account_name` to the recipient endpoint.
5. Server resolves the account again and compares the returned account name with the confirmed name.
6. Server creates the Paystack recipient and stores the recipient code and masked metadata only.
7. A different administrator verifies the pending destination.
8. Only an ACTIVE destination in the same currency is eligible for supplier payout approval.

The creator cannot verify their own destination. A supplier can have only one pending or active destination at a time. Revoke the old destination before registering a replacement.

## Safety boundaries

- Only NGN/NUBAN supplier bank destinations are enabled in this first version.
- Do not submit real supplier bank details to a test environment.
- Never store raw account numbers, Paystack secret keys, or full provider responses.
- A destination being ACTIVE does not itself send money.
- Supplier payout approval still reserves internal ledger funds only. The separate transfer initiation, webhook reconciliation and provider-status verification phase is not yet implemented.
- If a Paystack recipient is created but the local database save fails, an unused recipient may remain in Paystack. Review Paystack's Transfer Recipients dashboard before retrying.
- Migrations are pending and must not be run until the user confirms the coding phase is complete.

## Environment

Uses the existing `PAYSTACK_SECRET_KEY`. Keep the secret in the hosting provider's secret manager or local untracked `.env`; never commit it.


## Access control

Bank destination administration requires `FINANCE_ADMIN` or `SUPER_ADMIN`. General `ADMIN` accounts cannot register, verify or revoke supplier bank destinations. The separate finance role does not bypass dual-control rules.
