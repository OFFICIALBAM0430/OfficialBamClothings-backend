# Shared API Rate Limiting

In production, API and authentication rate limits use PostgreSQL-backed atomic counters so limits are shared across application instances. Development and test environments retain the in-memory default store.

The client key is HMAC-SHA256 hashed before storage; raw IP addresses are not written to the counter table. Separate prefixes isolate global API, login, verification, refresh and Google sign-in counters.

## Production setup

Apply the migration `20261207170000-create-api-rate-limit-counters.js` and set a strong random secret:

```env
RATE_LIMIT_KEY_SECRET=replace_with_a_long_random_secret
TRUST_PROXY=1
```

Set `TRUST_PROXY` to the exact trusted proxy configuration for the hosting topology. Do not blindly trust arbitrary forwarded headers. For a single trusted reverse proxy, `1` is commonly appropriate; verify this with the hosting provider.

If `TRUST_PROXY` is not configured, Express uses the direct socket address. The store is shared through PostgreSQL and therefore does not require Redis.
