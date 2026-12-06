# Finance Admin Role

The `FINANCE_ADMIN` role is a restricted staff role. It is separate from the general `ADMIN` role and does not grant access to general user administration, catalogue, supplier operations, inventory or platform settings.

## Access

- Financial reconciliation read endpoints
- Refund request and refund reconciliation endpoints
- Supplier payout requests, approvals/rejections, bank destination management and transfer/reconciliation endpoints

Supplier payout workflows still enforce requester/approver/transfer initiator/OTP finalizer separation. This role does not bypass those controls.

## Provisioning

The role is inserted by migration `20261207190000-add-finance-admin-role.js`. Public registration cannot assign it. Accounts should be provisioned through a controlled operational process after identity verification and staff approval.

The general admin user-status endpoint cannot suspend, activate or manage a FINANCE_ADMIN account; this prevents ordinary customer-management privileges from becoming a path to manage finance staff. Use the separately controlled staff identity process.

## Authentication assurance

This role does not itself implement MFA. Before production use, require MFA/step-up authentication through the organization's identity provider or a dedicated admin authentication layer, especially for refunds, bank destination changes and transfers. Do not treat email verification or an ordinary access token as MFA.
