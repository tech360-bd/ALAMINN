# English Learning referral integration — repository review only

> This file replaces an unverified operational integration guide. Previous content described partner-side enrollment/payment/callback behavior, secret sharing, production environment paths, and a live destination without current evidence. Those assertions and instructions are withdrawn. No external partner or production environment was accessed.

## What is present in this checkout

- English Learning referral route and local referral logic under `src/app/api/v1/english-learning/` and `src/lib/english-learning/`.
- Related data and audit models in both checked-in Prisma schemas.
- Route-level validation and local tests; see `tests/` for actual coverage.

Source code does not establish that a separate English platform exists, is configured, accepts the token contract, processes enrollment or payment, or returns callbacks. A referral row or generated URL is not proof of a completed student journey.

## Required gates before external use

1. Owner approves the destination, transfer notice/consent, permitted context fields, retention, and partner agreement.
2. Verify the exact callback contract, signature scope, replay protection, expiry, idempotency, and failure behavior with the counterpart.
3. Use a sandbox and synthetic test records only until acceptance is signed off.
4. Never place PII or secrets in URLs, logs, source control, or chat; use separately provisioned, least-privilege credentials and reviewed rotation.
5. Require explicit owner authorization for any live data transfer or public/business-impacting action.

Status in the current review: **repository code present; partner/provider verification not performed; production status unknown**.
