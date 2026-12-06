# Database backup and restore runbook

## Ownership and recovery objectives

Before launch, assign a named primary and backup database operator and approve measurable recovery point objective (RPO), recovery time objective (RTO), retention period and regional recovery location. Do not assume the default provider backup policy meets the business requirement.

## Backup controls

- Enable managed PostgreSQL automated backups and point-in-time recovery where supported.
- Keep encrypted backups in a separate cloud account/project and, where practical, a separate region from production.
- Restrict backup read, restore and deletion permissions to designated operators; require MFA and log access.
- Keep at least one immutable/retention-locked backup copy under a separate administrative boundary.
- Use a dedicated backup identity with least privilege.
- Never put database passwords in command arguments, shell history, Git, issue comments or logs. Use the hosting secret manager or a protected PGPASSFILE.
- Record backup completion, database identifier, timestamp, WAL/PITR position, encryption key reference and checksum in the operations record.
- Alert on missed backup windows, failed snapshots, expired retention and insufficient storage.

## Logical backup example

Run from an approved secure operations environment. Use a protected environment variable or PostgreSQL password file for connection credentials; never paste the connection string into a ticket.

~~~bash
umask 077
pg_dump --format=custom --no-owner --no-acl "$DATABASE_URL" --file="officialbam-prod-$(date -u +%Y%m%dT%H%M%SZ).dump"
sha256sum officialbam-prod-*.dump > officialbam-prod-checksums.txt
pg_restore --list officialbam-prod-*.dump > /dev/null
~~~

Upload the encrypted dump and checksum to the separate backup location. Verify object versioning/retention and record the immutable object identifier. A successful pg_dump exit alone is not proof of recoverability.

## Restore drill

1. Declare a controlled restore exercise; do not overwrite production.
2. Create an isolated PostgreSQL instance with matching major version/extensions and private network access.
3. Retrieve the backup and decryption key through approved identity controls.
4. Verify the checksum before restore.
5. Restore into the isolated database:

~~~bash
createdb officialbam_restore_drill
pg_restore --no-owner --no-acl --exit-on-error --dbname="$RESTORE_DATABASE_URL" officialbam-prod.dump
~~~

6. Apply provider PITR/WAL recovery to the approved target timestamp when the exercise requires point-in-time recovery.
7. Verify Sequelize migration history, required indexes, triggers and constraints.
8. Verify financial invariants: every posted ledger transaction balances debits and credits by currency; payment/refund references are unique; audit rows and external archive receipts are retained; outbox events remain recoverable.
9. Run model checks, automated tests and read-only health checks against the isolated instance.
10. Record achieved RPO/RTO, missing records, errors, operator approvals and corrective actions.

## Production recovery

- Freeze deployments and stop payout initiation first. Disable supplier transfer initiation while investigating.
- Preserve logs, provider references, database snapshots and audit archive receipts before making changes.
- Restore to a new instance, validate it, then promote only with engineering and finance approval.
- Do not run db:migrate:undo:all, manually edit financial records, or replay payments/transfers as a shortcut.
- After recovery, reconcile Paystack transactions, refunds, supplier transfers and ledger postings against provider records using the original references.
- Re-enable workers gradually after schema and queue validation. Supplier transfers remain disabled until finance signs off.

This repository does not run backups or restore production data automatically. The hosting provider's backup/PITR configuration and restore drill must be completed by the authorized operator.
