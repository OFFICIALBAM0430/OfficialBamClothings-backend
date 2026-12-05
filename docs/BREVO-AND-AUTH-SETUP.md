# Brevo and authentication configuration

## 1. Configure Brevo

1. Sign in to Brevo.
2. Open **Settings → Senders, Domains & Dedicated IPs** and add/verify the sender email address you want OfficialBamClothings to use.
3. Open **Settings → SMTP & API → API Keys** and generate an API key for this backend.
4. Configure these environment variables in the backend runtime (Render, hosting provider, or local .env):

```env
BREVO_API_KEY=your_real_brevo_api_key
BREVO_SENDER_EMAIL=your_verified_sender_email
BREVO_SENDER_NAME=OfficialBamClothings
FRONTEND_URL=https://your-frontend-domain
```

Use the API key, not the SMTP password. The API key must remain server-side and must never be placed in frontend code, committed to Git, or shared in chat. Brevo's transactional email endpoint is `POST https://api.brevo.com/v3/smtp/email`.

The verification email links to:

```
FRONTEND_URL/verify-email?token=...
```

The frontend must read the token query parameter and submit it to `POST /api/v1/auth/verify-email` as JSON: `{ "token": "..." }`.

## 2. Authentication environment variables

Generate two independent, cryptographically random secrets (at least 32 random bytes each) and set:

```env
JWT_ACCESS_SECRET=...
JWT_REFRESH_SECRET=...
ACCESS_TOKEN_EXPIRES_IN=15m
REFRESH_TOKEN_EXPIRES_IN=7d
```

Never reuse the same secret for access and refresh tokens. Keep production secrets in the hosting provider's environment-variable settings.

## 3. Required database changes

After pulling the repository, run the Sequelize migrations and seeders using the project's configured Sequelize CLI. New database objects:

- `email_verification_tokens`: hashed, expiring, one-time verification tokens.
- `auth_sessions`: refresh-token hashes and revocation/rotation state.

The default roles seeder must also have been run so that `CUSTOMER`, `ADMIN`, and `SUPER_ADMIN` exist.

## 4. Authentication endpoints

| Method | Endpoint | Purpose |
| --- | --- | --- |
| POST | `/api/v1/auth/register` | Register a customer and send verification email |
| POST | `/api/v1/auth/verify-email` | Verify a one-time email token |
| POST | `/api/v1/auth/resend-verification` | Send a replacement verification email |
| POST | `/api/v1/auth/login` | Issue access and refresh tokens |
| POST | `/api/v1/auth/refresh` | Rotate refresh token and issue a new token pair |
| POST | `/api/v1/auth/logout` | Revoke the current session (Bearer access token required) |

Send access tokens as `Authorization: Bearer <access_token>`. Store refresh tokens securely and send them only to the refresh endpoint. A refresh token is single-use: rotation revokes its previous session. Reuse of a revoked refresh token revokes every active session for that account. Logout revokes the current session, so its access and refresh tokens stop working.

## 5. Administrator accounts

Public registration always assigns the `CUSTOMER` role. A client cannot request or submit an administrator role. Create or promote administrator accounts only through a controlled, audited database/operations process. Authorization middleware reads the current role from PostgreSQL on every request, so a demotion or account deactivation takes effect without waiting for a JWT to expire.

## 6. Frontend handling

- Keep the access token in memory where possible.
- Prefer a Secure, HttpOnly, SameSite cookie for refresh tokens in production; if using cookies, add CSRF protection and update the refresh endpoint to read the cookie.
- Do not put refresh tokens in URLs, localStorage, logs, analytics, or error reports.
- On logout, discard client-side tokens after the API confirms the session has been revoked.
