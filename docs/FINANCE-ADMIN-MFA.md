# Finance administrator authenticator MFA

Finance administrators and super administrators must complete a TOTP authenticator challenge before accessing finance reconciliation, refunds, supplier payout approvals, bank-destination management, or supplier transfer operations.

## Security design

- TOTP follows the RFC 6238 time-based one-time-password format: SHA-1, six digits, 30-second period, with a one-step clock-skew window.
- MFA secrets are encrypted at rest with AES-256-GCM. The encryption key is supplied separately through `ADMIN_MFA_ENCRYPTION_KEY`.
- A TOTP time-step can be consumed only once per finance account, including across sessions.
- Successful step-up verification is recorded on the authenticated session and remains valid for ten minutes.
- Invalid attempts are rate-limited.
- General `ADMIN` access to read-only financial reconciliation routes remains unchanged; write/finance routes require `FINANCE_ADMIN` or `SUPER_ADMIN` and step-up.
- Enrolling MFA cannot replace an already-enabled credential. A supervised reset must be handled operationally by an authorized super administrator; there is intentionally no self-service disable/reset endpoint.

## Environment configuration

Generate a dedicated 32-byte key and store it in the production secret manager:

```bash
openssl rand -hex 32
```

Set the resulting 64-character hexadecimal value as `ADMIN_MFA_ENCRYPTION_KEY`. Do not reuse JWT, Paystack, Brevo, or rate-limit secrets. Back up this key securely: losing it makes existing authenticator secrets undecryptable. Rotate only with a planned re-enrollment process.

## Enrollment and challenge API

All routes require a valid bearer session and the current database role to be `FINANCE_ADMIN` or `SUPER_ADMIN`.

1. `GET /api/v1/admin/mfa/status` — check enrollment state.
2. `POST /api/v1/admin/mfa/enroll` with JSON `{"current_password":"your-current-password"}` — requires password reauthentication, then returns a one-time TOTP secret and `otpauth://` URI, valid for ten minutes. Display this only over HTTPS and never log or persist it in frontend analytics.
3. `POST /api/v1/admin/mfa/confirm-enrollment` with JSON `{"code":"123456"}` — verifies the first authenticator code and enables MFA.
4. `POST /api/v1/admin/mfa/challenge` with JSON `{"code":"123456"}` — records a successful step-up on the current session for ten minutes.

The frontend should show the enrollment secret once, then discard it after confirmation. Do not send authenticator codes to email, logs, or analytics.

## Deployment

1. Generate and configure `ADMIN_MFA_ENCRYPTION_KEY` in the secret manager.
2. Apply migrations in normal chronological order with `npx sequelize-cli db:migrate`.
3. Provision finance users through the trusted staff-provisioning process.
4. Require each finance user to enroll and verify an authenticator before granting access to finance operations.
5. Confirm the frontend handles `403` with code `ADMIN_MFA_REQUIRED` by prompting for a fresh authenticator code.
6. Test enrollment, wrong-code rejection, replay rejection, ten-minute expiry, session revocation, and recovery procedures before production.

There is no self-service recovery code in this implementation. If an authenticator is lost, use a documented, identity-verified, two-person administrative recovery procedure and record it in the external audit system before resetting the credential. Do not bypass the MFA guard or directly edit production rows as a routine workaround.
