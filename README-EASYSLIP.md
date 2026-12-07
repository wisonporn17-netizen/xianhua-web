# Membership payments through EasySlip

The membership page now accepts bank transfer receipts through EasySlip Developer API v2. No card payments, recurring debits, manual approval button, or client-supplied entitlement grants are involved. The existing Omise server routes remain available for old integrations; the new membership page does not load or use Omise.

## Setup

1. Create an account at https://developer.easyslip.com/ and create an API application. Register/link the exact receiving bank account to that application's branch. See https://document.easyslip.com/en/guide/authentication and https://document.easyslip.com/en/v2/bank-accounts/.
2. Apply `supabase/membership_59.sql`, then `supabase/easyslip_membership.sql`, then `supabase/membership_79.sql` in that order. All were applied to the current Supabase project on 2026-12-07. The last migration preserves earlier 59-baht history while allowing only new 79-baht membership grants. Run the complete sequence when rebuilding a database.
3. Set these Vercel Production environment variables, then redeploy:
   - `EASYSLIP_API_KEY`: Developer API Bearer token, saved as Secret. Not a Partners API key.
   - `PAYMENT_RECEIVER_ACCOUNT`: full bank account number, not a masked number or PromptPay phone number.
   - `PAYMENT_RECEIVER_BANK_CODE`: three-digit bank code, preserving leading zeroes (for example 004 or 014).
   - `PAYMENT_RECEIVER_NAME`: actual account holder name shown to customers.
   - `PAYMENT_RECEIVER_BANK_NAME`: bank display name (optional; defaults to the code).
   - Existing Supabase server credentials must remain configured.
4. Before opening public registration, verify the provider account, account registration, quota, and an actual receipt in a controlled owner-performed payment. No real payment or paid provider request has been performed by the agent.

Missing credentials or recipient settings keep signup disabled and prevent displaying transfer details. Before enabling checkout or creating an order, the server also checks the actual EasySlip connection, branch status, package expiry, remaining quota, and exact registered receiving bank/account using read-only API requests. Checks share a 60-second cache on each warm server instance; raw provider account data is never returned by the public configuration endpoint. No keys, bank account information, or receipt images belong in git or chat. Bank account details configured here are deliberately displayed only to authenticated customers who create their payment order. The upload page explicitly discloses transmission of the receipt to EasySlip.

## Flow and safeguards

Authenticated customers create/reuse a 30-minute order for 79.00 THB before transferring. Receipts can be submitted during the order and for 15 minutes afterward, but the bank-reported transfer time must be between order creation and its transfer deadline. Refresh recovery stores only the opaque order ID in sessionStorage and retrieves data with server-side ownership checks. After the transfer deadline, the page hides the account details and warns against new or duplicate transfers.

The server uploads the image directly to `https://api.easyslip.com/v2/verify/bank` with account matching and the fixed amount. It validates the full matched account and bank, raw receiver bank, THB amount/country, timestamp, sender bank, and bank transaction reference. Receipt image bytes and provider raw responses are not retained by this application. The payment ledger stores the minimum transaction reference, amount, transfer time, order/user identifiers and membership expiry. Provider processing/retention is governed separately by EasySlip's policies.

Database functions are service-role-only. An atomic lease limits concurrent verification per order; attempts are limited to 10 per order with a 10-second interval. Pending orders are reused; creation is limited to 5 per account per hour. A global unique `(sender-bank:transaction-reference)` key prevents one receipt activating multiple accounts or orders. Order completion, receipt insertion and one-month entitlement renewal are one transaction. Repeating an already completed order returns the original expiry. Entitlement renewal preserves existing unexpired membership time.

Provider `checkDuplicate` is intentionally false. Single use is enforced in our committed receipt ledger rather than burning a valid receipt when the provider succeeds but our database temporarily fails. Provider outages, uncertain responses, wrong receipts and failed activation never return success. A fresh bank transfer may temporarily return pending; customers can retry the original receipt without paying again.

This verifies a real transfer and prevents reuse; it does not prove who owns a genuine receipt if it is stolen before its first submission. Fixed-price ordinary bank transfers do not cryptographically bind the sender to a site account. Full automation still requires an active provider account and a successful live integration check. Existing public video origin URLs are a separate hosting concern; site membership is not DRM.

## Validation

Automated tests include wrong receiver/amount/currency/time, malformed references and file bytes, provider failures, unauthenticated submissions, ignored client identity/amount, duplicate-grant rejection, and idempotence. SQL rollback-only tests on the actual database verified pending-order reuse, nonce checking, one-month grant, repeated-order idempotence, global duplicate receipt rejection, unchanged expiry after rejection, and denial of authenticated-client receipt writes/RPC grants. All test writes were rolled back.
