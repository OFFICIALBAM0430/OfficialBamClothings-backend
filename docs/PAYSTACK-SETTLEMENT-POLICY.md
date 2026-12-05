# Paystack settlement policy — OfficialBamClothings

## Selected arrangement

OfficialBamClothings uses **Paystack automated settlement to one company bank account**. Customer payments are collected under the OfficialBamClothings Paystack business account and settled by Paystack to the single payout account configured in the Paystack Dashboard.

This is a single-store arrangement. Suppliers provide fulfilment/inventory services; they are not beneficiaries of customer payment splits and do not receive automatic platform payouts.

## Configure the company payout account

1. Sign in to the OfficialBamClothings Paystack Dashboard.
2. Open **Settings → Accounts**.
3. Confirm the payout bank account is the intended OfficialBamClothings company account.
4. For a Registered Business in Nigeria, Paystack requires an eligible corporate bank account whose account name matches the business registration documents.
5. Confirm the business has completed Paystack's compliance/activation requirements before switching to live mode.

Only an appropriately permissioned Paystack Dashboard user should change the payout account. Do not store the bank account number or banking credentials in this repository or frontend environment.

## Important: settlement is separate from the seven-day return policy

Paystack automated settlement is controlled by Paystack's payout schedule; it is not delayed by this application's seven-day return-window timer. Paystack's current support documentation describes automatic payouts to the configured account and a typical NGN Nigeria schedule of T+1 working day, subject to account status, transaction type, weekends, holidays and provider review.

The application's seven-day process is an **internal accounting and refund-control workflow only**:
- carrier-confirmed delivery starts the seven-day (168-hour) return window;
- after that window, the worker posts an internal ledger journal from order escrow liability to OfficialBamClothings merchant payable;
- this journal does not hold, transfer, or settle money at Paystack or a bank;
- no supplier bank transfer or split settlement is performed by this application.

Because Paystack may already have settled a payment before the seven-day return window ends, the internal ledger must not be described as proof that cash remains held or available. Refund eligibility and actual refund success remain subject to Paystack's refund rules, available balance, and reconciliation. Do not promise customers that funds are physically held for seven days.

## Supplier fulfilment

A supplier may fulfil an order using supplier inventory. This does not create a supplier beneficiary or allocate customer payment proceeds to that supplier. Any supplier invoice/payment is a separate company payable process outside this customer checkout settlement integration.

## References

- Paystack: Getting your money — https://support.paystack.com/en/articles/2125314
- Paystack: How to activate your business — https://support.paystack.com/en/articles/2125506
