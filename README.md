# OfficialBamClothings Backend

Node.js/Express API for the OfficialBamClothings premium fashion store. The application supports a single merchant with a combination of owned inventory and supplier-fulfilled products.

> **Production status:** this repository contains the application and deployment controls, but a passing CI run is not production approval. Production migrations, provider credentials, backup/restore verification, external audit archiving, finance onboarding and legal/payment-provider sign-off remain separate release gates. Supplier transfers are disabled by default.

## Technology

- Node.js 20+
- Express 5 (CommonJS)
- PostgreSQL with Sequelize 6
- Jest and Supertest
- Paystack for payment processing
- Google ID-token sign-in
- Brevo transactional email
- AfterShip shipment tracking

## Core business rules

- Account is required for checkout.
- Product catalogue supports multiple display currencies; Paystack payment currencies must be explicitly supported by the configured Paystack account. The financial ledger uses integer minor units and NGN as its configured base currency.
- Checkout reserves stock for a temporary period (30 minutes by default; configurable with `ORDER_RESERVATION_MINUTES`).
- Payment is verified server-side against the original provider reference, amount and currency.
- Ambiguous payment/refund/transfer outcomes must be reconciled using the existing provider reference. Never create a replacement reference or blindly retry a transfer after a timeout.
- Merchant release waits for delivery and the full 48-hour return window.
- Supplier payouts require the controlled approval, initiation and OTP-finalization flow. Active or processed refunds block payout.
- Paystack settlement to the company's account plus an internal ledger is **not regulated escrow** and is not a segregated trust account.

## Getting started

### Requirements

- Node.js 20 or later
- PostgreSQL
- Git

### Install

```bash
git clone https://github.com/OFFICIALBAM0430/OfficialBamClothings-backend.git
cd OfficialBamClothings-backend
npm ci
cp .env.example .env
```

Fill the local `.env` with development-only credentials. Never commit `.env` or paste production secrets into source control, logs or issue comments.

### Configure the database

Set `DATABASE_URL` to a local PostgreSQL connection string. Review the Sequelize configuration and migrations before applying them to any database.

For a new local development database:

```bash
npx sequelize-cli db:migrate
npm run dev
```

The migration command changes the selected database. Confirm `DATABASE_URL` points to a disposable/local database before running it. Do not run migrations against production as part of routine code review.

### Run checks

```bash
npm test
npm run test:coverage
npm audit
```

The CI workflow runs dependency auditing, Jest tests and PostgreSQL-backed integration/migration checks. Consult the latest GitHub Actions run for the exact commit being considered for deployment.

## Environment configuration

See [`.env.example`](.env.example) for the complete placeholder list. Important settings include:

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | PostgreSQL connection |
| `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET` | Separate signing secrets |
| `RATE_LIMIT_KEY_SECRET` | HMAC key for shared rate-limit client identifiers |
| `TRUST_PROXY` | Trusted hosting proxy configuration |
| `FRONTEND_URL` | Approved frontend origin and email verification/password reset link base |
| `GOOGLE_CLIENT_ID` | Google OAuth web client ID |
| `BREVO_API_KEY`, `BREVO_SENDER_EMAIL` | Transactional email provider |
| `PAYSTACK_SECRET_KEY`, `PAYSTACK_WEBHOOK_SECRET` | Paystack server-side integration |
| `PAYSTACK_SUPPORTED_CURRENCIES` | Allowlist of currencies supported by the configured Paystack account |
| `AFTERSHIP_API_KEY`, `AFTERSHIP_WEBHOOK_SECRET` | Carrier tracking integration |
| `ADMIN_MFA_ENCRYPTION_KEY` | 32-byte/64-hex AES-256-GCM key for finance authenticator secrets |
| `OPERATIONAL_ALERTS_ENABLED` | Enables operations email alerts only after Brevo delivery is verified |
| `FINANCIAL_AUDIT_SINK_URL`, `FINANCIAL_AUDIT_SINK_HMAC_SECRET` | External append-only archive receiver |

Generate the finance MFA encryption key with:

```bash
openssl rand -hex 32
```

Store production values only in the hosting provider's secret manager. Use separate, high-entropy access/refresh secrets and do not reuse keys across purposes.

## API overview

All versioned routes use the `/api/v1` prefix.

| Area | Base path | Purpose |
| --- | --- | --- |
| Health | `/api/v1/health` | Basic liveness response |
| Authentication | `/api/v1/auth` | Registration, email verification, password login/reset/change, profile editing, Google sign-in, refresh, logout and logout-all |
| Admin MFA | `/api/v1/admin/mfa` | Finance authenticator enrollment and step-up challenge |
| Catalogue | `/api/v1/catalogue` | Public categories/products and admin catalogue management |
| Inventory | `/api/v1/inventory` | Inventory administration |
| Suppliers | `/api/v1/suppliers` | Supplier records and management |
| Cart | `/api/v1/cart` | Customer cart |
| Wishlist | `/api/v1/wishlist` | Authenticated customer saved products |
| Coupons | `/api/v1/coupons` | Coupon validation, admin creation, redemption limits and order discounts |
| Shipping | `/api/v1/shipping` | Shipping options and shipment tracking |
| Orders | `/api/v1/orders` | Customer order creation/history plus protected admin order management |
| Payments | `/api/v1/payments` | Payment initialization and verification |
| Paystack webhook | `/api/v1/webhooks/paystack` | Signed Paystack webhook receiver |
| AfterShip webhook | `/api/v1/webhooks/aftership` | Signed carrier webhook receiver |
| Refunds | `/api/v1/refunds` | Refund requests and finance-controlled processing |
| Merchant releases | `/api/v1/merchant-releases` | Merchant release workflow |
| Supplier payouts | `/api/v1/supplier-payouts` | Restricted supplier payout workflow |
| Notifications | `/api/v1/notifications` | In-app notifications and preferences |
| Financial reconciliation | `/api/v1/financial-reconciliation` | Finance dashboard, ledger, exceptions, audit and queue health |

Interactive API details and request schemas should be treated as defined by the current route validators/controllers. Do not infer permissions from route names: the backend enforces authentication, role checks and finance MFA step-up.

## Roles and sensitive operations

- `CUSTOMER` accounts use customer-facing shopping and order features.
- `ADMIN` is limited to explicitly permitted general administration and read-only financial visibility.
- `FINANCE_ADMIN` and `SUPER_ADMIN` are required for sensitive finance write operations and must complete recent authenticator MFA.
- Public registration and Google sign-in must never grant privileged finance roles.

Finance MFA uses TOTP and a ten-minute session step-up. See [`docs/FINANCE-ADMIN-MFA.md`](docs/FINANCE-ADMIN-MFA.md).

## Background jobs and feature flags

Workers are disabled by default until their migrations and provider configuration have been verified:

```env
OPERATIONAL_ALERTS_ENABLED=false
FINANCIAL_AUDIT_EXPORT_ENABLED=false
FINANCIAL_AUDIT_OUTBOX_ENABLED=false
NOTIFICATION_OUTBOX_ENABLED=false
EMAIL_NOTIFICATION_OUTBOX_ENABLED=false
WEBHOOK_INBOX_ENABLED=false
PAYSTACK_SUPPLIER_TRANSFERS_ENABLED=false
```

Do not enable a worker before applying and verifying its matching migration. Use [`docs/OUTBOX-DEPLOYMENT-CHECKLIST.md`](docs/OUTBOX-DEPLOYMENT-CHECKLIST.md) for dependency order and controlled activation.

## Operational and security runbooks

- [Render deployment and operations](docs/RENDER-DEPLOYMENT.md)
- [Production readiness checklist](docs/PRODUCTION-READINESS-CHECKLIST.md)
- [Security and integration review](docs/SECURITY-INTEGRATION-REVIEW.md)
- [Database backup and restore](docs/DATABASE-BACKUP-RESTORE.md)
- [Incident response](docs/INCIDENT-RESPONSE-RUNBOOK.md)
- [Outbox deployment](docs/OUTBOX-DEPLOYMENT-CHECKLIST.md)
- [Finance administrator MFA](docs/FINANCE-ADMIN-MFA.md)
- [External financial audit archive](docs/FINANCIAL-AUDIT-ARCHIVE.md)
- [Admin financial reconciliation](docs/ADMIN-FINANCIAL-RECONCILIATION.md)

## Production release gates

Before launch, the release owner must verify all of the following outside CI:

1. Back up the intended database and complete an isolated restore drill with approved RPO/RTO.
2. Review and apply pending Sequelize migrations to the intended database in a controlled release window.
3. Provision production secrets and verify TLS, CORS, proxy trust and provider webhook configuration.
4. Complete Paystack test-mode checkout, webhook replay, refund, reversal and reconciliation tests.
5. Verify Brevo sender and controlled transactional/operations alert delivery.
6. Provision and independently test the external WORM/retention-locked archive receiver before enabling audit export.
7. Provision finance staff through the controlled process, enroll MFA and test separation of duties.
8. Obtain finance, legal and payment-provider approval for the funds flow and supplier payout arrangement.
9. Complete an independent penetration test and production access review.
10. Keep real supplier transfers disabled until every payout gate has written approval.

See [`docs/PRODUCTION-READINESS-CHECKLIST.md`](docs/PRODUCTION-READINESS-CHECKLIST.md). Passing tests does not prove that external providers, production credentials, backups, legal arrangements or live money movement are ready.


## Latest storefront features and database migrations

The storefront now includes customer profile editing, password change and email-based password reset, Google sign-in, persistent wishlists, server-side catalogue search/filter/sort/pagination, checkout coupon validation, and administrator pages for shipping zones/rates and coupons.

The following migrations were added for these features:

- `20261208100000-create-password-reset-tokens.js`
- `20261208110000-create-wishlist-items.js`
- `20261208120000-create-coupons-and-redemptions.js`

Before deploying this backend revision, inspect the target database and apply pending migrations using the configured direct migration connection. The production migration command is `npm run migrate`; run it only after confirming the deployment environment and database backup. Do not run it from a local shell pointed at a production database without an approved change window.

Password reset and verification email links use `FRONTEND_URL`. Google sign-in requires the same Google OAuth Web Client ID in backend `GOOGLE_CLIENT_ID` and frontend `NEXT_PUBLIC_GOOGLE_CLIENT_ID`, with the exact frontend origins authorized in Google Cloud.

Coupon percentage values are whole percentages (1–100). Fixed discounts, minimum spends and maximum discount caps are stored in integer minor currency units. Coupon usage is locked and recorded inside the order-creation transaction; the coupon is revalidated server-side when the order is created.
