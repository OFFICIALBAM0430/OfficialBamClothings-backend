# Google Sign-In

## Endpoint

`POST /api/v1/auth/google`

Request body:

```json
{
  "id_token": "Google Identity Services ID token"
}
```

The frontend obtains the ID token using Google Identity Services and sends it to this API over HTTPS. Do not send an access token or a client-supplied email as proof of identity.

## Verification and account linking

- The backend verifies the JWT signature with Google's published RSA signing keys (JWKS), caching keys according to Google's cache headers and refreshing when a key rotates.
- It checks the RS256 algorithm, issuer, expiry, issued-at time, audience against `GOOGLE_CLIENT_ID`, subject, and verified email claim.
- Google sign-in is restricted to CUSTOMER accounts; ADMIN and SUPER_ADMIN accounts cannot use this public OAuth endpoint.
- New Google accounts are created with the CUSTOMER role and are immediately email-verified.
- An existing CUSTOMER account with the same verified email is linked to the Google subject. Its password is not changed.
- Disabled or suspended accounts are rejected.
- The normal access/refresh session system is used, so refresh rotation, logout, and token revocation remain consistent.
- Google-only users have a null password hash; password login will not authenticate them until they explicitly set a password through a future account-security flow.

## Google Cloud setup

1. Create or select a Google Cloud project.
2. Configure the OAuth consent screen and publish/test it as appropriate.
3. Create an OAuth Client ID of type Web application.
4. Add the exact frontend origins to Authorized JavaScript origins.
5. Set `GOOGLE_CLIENT_ID` in the backend environment to the Web Client ID.
6. Configure the same client ID in the frontend Google Identity Services integration.

Never put a client secret or service-account key in the frontend or repository. This implementation uses the public Web Client ID only.

## Database

Run the migration `20261207100000-add-google-sign-in-to-users.js` during the planned migration phase. It adds a unique Google subject and allows password_hash to be null for Google-only accounts. The migration has not been run by this code change.