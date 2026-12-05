# Pending Order Expiry

The server starts a lightweight worker that checks every 60 seconds for unpaid orders whose stock reservation has expired.

For each order, it locks the order, active stock reservations and inventory rows in a database transaction. It releases reserved quantities, marks reservations RELEASED, expires pending payment attempts and marks the order CANCELLED / EXPIRED. A later Paystack success is not discarded: payment verification records it in the internal escrow ledger and moves the order to PAYMENT_REVIEW because its stock hold has expired.

This worker is a convenience for a single always-on API process. For multi-instance production deployment, use a dedicated worker or distributed scheduler; row locks prevent two workers from expiring the same order concurrently.
