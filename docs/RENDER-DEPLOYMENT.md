# Render deployment and operations

**Application:** OfficialBamClothings Backend  
**Runtime:** Node.js / Express  
**Source:** `OFFICIALBAM0430/OfficialBamClothings-backend`  
**Branch:** `main`

This runbook describes a controlled Render deployment. It does not create a Render service, inspect the user's Render account, configure secrets, or apply database migrations.

## 1. Render web service settings

Create or open the existing Render **Web Service** connected to this GitHub repository.

| Setting | Value |
| --- | --- |
| Runtime | Node |
| Branch | `main` |
| Root directory | Leave blank (repository root) |
| Build command | `npm ci` |
| Start command | `npm start` |
| Node version | `22` (set `NODE_VERSION=22`) |
| Health check path | `/api/v1/health` |
| Auto-deploy | Prefer deploy-after-CI / manual approval for production |

The application uses the `PORT` value supplied by Render and explicitly binds to `0.0.0.0`. Do not hard-code a production port in Render.

The current health endpoint is a basic HTTP liveness response. It does not independently query PostgreSQL. Startup currently authenticates to PostgreSQL before opening the HTTP listener, so a failed initial database connection prevents the service from starting. A successful health check after startup does not prove that the database remains available or that all providers are healthy.

## 2. PostgreSQL connection

This project is configured to use **Neon PostgreSQL** with the Render web service.

In Neon, open **Connect** and select the production branch, database and role. Copy both connection strings:
- **Pooled connection** (hostname contains `-pooler`): set this as Render's `DATABASE_URL` for normal API traffic.
- **Direct connection** (hostname does not contain `-pooler`): use this as `MIGRATION_DATABASE_URL` only when running Sequelize migrations.

Keep `sslmode=require` (and `channel_binding=require` when supplied by Neon). The application and Sequelize CLI enforce TLS certificate verification; do not disable `rejectUnauthorized` to work around connection errors.

Neon recommends pooled connections for application traffic and direct connections for schema migrations. The pooled endpoint uses PgBouncer transaction pooling and is not the right endpoint for migration tooling.

If using Render Postgres:
- Place the web service and database in the same Render region.
- Prefer the private/internal connection path when compatible with the application's TLS verification settings.
- **Important code-specific check:** `src/config/database.js` currently enables TLS in production with certificate verification (`rejectUnauthorized: true`). Do not disable certificate verification to make a connection work. Validate the actual connection from a Render deploy before production traffic. Render's internal Postgres TLS certificates and external managed TLS endpoints have different trust characteristics.
- If the internal URL is incompatible with strict certificate verification, use the external URL with TLS required (`sslmode=require`) and restrict external database access to the necessary Render outbound IP ranges and approved operator/CI addresses. Do not leave broad public access enabled for production.
- Store the selected connection string in Render's secret environment settings as `DATABASE_URL`. Never commit it to Git.

If using a non-Render database, follow that provider's TLS and network access requirements. Do not assume Render's internal URL guidance applies.

The application uses a Sequelize pool with a maximum of 10 connections per process. Account for every web instance, worker and administrative connection when selecting the database connection limit. Do not increase instance count without reviewing total PostgreSQL connection usage.

## 3. Run database migrations safely

Do **not** add `npm run migrate` to the Render build or start command.

Render Free web services do not provide dashboard/SSH shell access or one-off jobs, and Render's pre-deploy command is not available on the Free plan. Run migrations from a trusted operator workstation using the Neon **direct** connection string instead.

The repository provides:
- `npm run migrate:status` — inspect applied/pending migrations.
- `npm run migrate` — apply pending migrations.

Before applying migrations:
1. Confirm the target Neon project, production branch, database and role.
2. Confirm a current backup/restore point and recovery procedure.
3. Set `MIGRATION_DATABASE_URL` in the local shell to Neon's direct (non-pooled) URL; do not paste it into chat or commit it.
4. Run `npm run migrate:status` and review the pending migration list.
5. Apply only after explicit production approval with `npm run migrate`.
6. Verify the migration status again and run application smoke tests.

Example for Linux/macOS shell (paste the real URL only into your private terminal):

```bash
export MIGRATION_DATABASE_URL='postgresql://...direct-neon-host.../database?sslmode=require'
npm run migrate:status
# Only after backup and approval:
npm run migrate
npm run migrate:status
unset MIGRATION_DATABASE_URL
```

For PowerShell, set it for the current session with `$env:MIGRATION_DATABASE_URL = '...'`, run the same npm commands, then clear it with `Remove-Item Env:MIGRATION_DATABASE_URL`.

The production Sequelize CLI config intentionally requires `MIGRATION_DATABASE_URL`, so migrations cannot accidentally run against the application's pooled `DATABASE_URL`.

## 4. Render environment variables

Add values through **Render Dashboard → Web Service → Environment**. Use Render's secret environment-variable controls; do not put secret values in GitHub, `render.yaml`, screenshots, logs or chat.

Set the non-secret deployment values:
- `NODE_ENV=production`
- `NODE_VERSION=22`
- `TRUST_PROXY=1` only after confirming the Render proxy topology and testing client IP/rate-limit behaviour. Do not broaden trust without validation.
- `FRONTEND_URL` to the exact HTTPS production frontend origin.
- `PAYSTACK_SUPPORTED_CURRENCIES=NGN` unless the merchant's Paystack account and end-to-end tests explicitly support additional currencies.

Set required secrets using unique, strong values:
- `DATABASE_URL` (Neon pooled connection URL)
- `JWT_ACCESS_SECRET`
- `JWT_REFRESH_SECRET` (different from access secret)
- `RATE_LIMIT_KEY_SECRET`
- `ADMIN_MFA_ENCRYPTION_KEY` (32 random bytes encoded as 64 hexadecimal characters)
- `GOOGLE_CLIENT_ID`
- `BREVO_API_KEY`
- `BREVO_SENDER_EMAIL`
- `PAYSTACK_SECRET_KEY`
- `PAYSTACK_WEBHOOK_SECRET`
- `AFTERSHIP_API_KEY`
- `AFTERSHIP_WEBHOOK_SECRET`

Add the audit archive URL/HMAC secret and operational alert recipient only after the receiver and Brevo sender have been independently verified.

Generate a 32-byte finance MFA encryption key locally with `openssl rand -hex 32`. Never paste the generated value into a repository file or support ticket.

## 5. Keep these feature flags disabled initially

Do not enable any of these until the corresponding migrations, external services and controlled test plan have been completed:

```env
OPERATIONAL_ALERTS_ENABLED=false
FINANCIAL_AUDIT_EXPORT_ENABLED=false
FINANCIAL_AUDIT_OUTBOX_ENABLED=false
NOTIFICATION_OUTBOX_ENABLED=false
EMAIL_NOTIFICATION_OUTBOX_ENABLED=false
WEBHOOK_INBOX_ENABLED=false
PAYSTACK_SUPPLIER_TRANSFERS_ENABLED=false
```

In particular, keep supplier transfers disabled. Do not use a Render deploy hook or automatic pre-deploy command to run production migrations at this stage.

## 6. Database backup and recovery

Render's current documentation states:
- Point-in-time recovery is available for paid Render Postgres plans, not Free databases.
- Recovery windows are based on workspace plan (currently 3 days for Hobby and 7 days for Pro or higher).
- A PITR recovery creates a new database instance, allowing validation before switching application connections.
- Render logical exports are retained for seven days after creation; they are not a substitute for a separately retained off-account backup.

Before the first production migration:
1. Confirm the database plan and the actual PITR recovery window shown in the dashboard.
2. Create a logical export and store a protected copy outside the production database/account.
3. Perform a restore into a separate, isolated database.
4. Verify schema/migration state, key business tables, row counts, ledger debit/credit balance, payment/refund/payout state consistency and application connectivity.
5. Record restore duration and achievable RPO/RTO.
6. Only after a successful restore drill, schedule reviewed production migrations with a rollback/forward-recovery plan.

Do not test restore by overwriting the live database.

## 7. Deployment and smoke-test sequence

1. Confirm the GitHub Actions run for the exact commit is green.
2. Confirm Render is deploying the intended commit and branch.
3. Confirm the service starts and `GET /api/v1/health` returns HTTP 200.
4. Confirm the service can authenticate to PostgreSQL using the configured TLS/network path.
5. Confirm the frontend origin is accepted by CORS.
6. Verify registration, email verification, login, refresh rotation, logout and logout-all using test accounts.
7. Verify Google sign-in with the configured production OAuth client and approved origins.
8. Complete Paystack test-mode initialization, callback, webhook signature verification, amount/currency verification and idempotent payment recording.
9. Test refund and reversal paths, including provider timeout/ambiguous outcomes, without initiating real supplier transfers.
10. Verify AfterShip test webhook signature and shipment status updates.
11. Verify finance MFA and role separation using dedicated non-customer test accounts.
12. Confirm logs contain no secrets, tokens, OTPs, bank details or raw provider payloads.

Do not enable optional workers or supplier transfers merely because the web service deploy succeeds.

## 8. External production gates

- Provision an independently administered WORM/retention-locked audit receiver; test HMAC verification, durable acknowledgement, idempotency and retrieval.
- Verify Brevo sender/domain and send a controlled test email before enabling operational alerts or email outbox delivery.
- Configure finance administrators and enroll authenticator MFA only after the MFA key and migration are in place.
- Obtain finance, legal and payment-provider sign-off for the funds flow. Paystack settlement into the company account plus an internal ledger is not regulated escrow or a segregated trust account.
- Complete independent penetration testing and a production access review.
- Keep supplier bank transfers disabled until approval, reconciliation and live provider tests are signed off.

## 9. Render and Neon references

- [Render Web Services](https://render.com/docs/web-services)
- [Render Node/Express quickstart](https://render.com/docs/deploy-node-express-app)
- [Render environment variables and secrets](https://render.com/docs/configure-environment-variables)
- [Render health checks](https://render.com/docs/health-checks)
- [Neon connection guide](https://neon.com/docs/get-started/connect-neon)
- [Neon connection pooling](https://neon.com/docs/connect/connection-pooling)
- [Render free plan limitations](https://render.com/docs/free)
- [Render Postgres connections](https://render.com/docs/postgresql-creating-connecting)
- [Render Postgres backups and recovery](https://render.com/docs/postgresql-backups)
- [Render private networking](https://render.com/docs/private-network)
