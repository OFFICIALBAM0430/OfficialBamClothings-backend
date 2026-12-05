# Admin API

All endpoints in this module require an access token:

`Authorization: Bearer <access_token>`

The authenticated account must currently have the `ADMIN` or `SUPER_ADMIN` role in the database. Revoked or expired sessions are rejected.

Base path: `/api/v1/admin`

## Dashboard

`GET /dashboard`

Returns user totals, product total, active supplier total, inventory record total, and low-stock record total.

## List users

`GET /users?page=1&limit=20&status=ACTIVE&role=CUSTOMER&search=ada`

Query parameters are optional:
- `page`: positive integer, defaults to 1
- `limit`: integer from 1 to 100, defaults to 20
- `status`: `ACTIVE`, `SUSPENDED`, or `PENDING_VERIFICATION`
- `role`: `CUSTOMER`, `ADMIN`, or `SUPER_ADMIN`
- `search`: searches first name, last name, and email

Password hashes are never returned.

## Get user

`GET /users/:userId`

Returns the selected user's profile, role, and saved addresses. Password hashes are excluded.

## Update customer account status

`PATCH /users/:userId/status`

JSON body:

```json
{ "status": "SUSPENDED" }
```

Allowed values: `ACTIVE` and `SUSPENDED`.

A customer must have verified their email before an administrator can set the account to `ACTIVE`. Suspending a customer revokes all of that customer's active sessions immediately. An administrator cannot change their own status or manage another ADMIN/SUPER_ADMIN through this customer status endpoint.

## Admin provisioning

Public registration always creates CUSTOMER accounts. There is intentionally no public endpoint for assigning ADMIN or SUPER_ADMIN roles. Provisioning or changing privileged roles must be performed through a separately controlled, audited operational process.
