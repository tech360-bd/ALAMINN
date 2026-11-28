# ALO Education integration — repository review only

> This file replaces an unverified operational integration guide. Historical versions asserted external account handling, shared secrets, production file paths, partner API behavior, and successful end-to-end callbacks that are not established by this repository review. Do not configure a live integration or share secrets based on this document. No external partner or production environment was contacted.

## What is present in this checkout

- Higher Study referral code and token utilities: `src/lib/higher-study/integration.ts` and related route handlers under `src/app/api/v1/higher-study/`.
- Referral and audit data models: `prisma/schema.prisma` and `prisma/schema.mysql.prisma`.
- Consent and input validation are enforced in the local route implementation and covered by tests where indicated in the test suite.

These code paths do not prove that a counterpart system is configured, that the shared secret is provisioned, that PII handling on another domain meets policy, or that a referral/callback works end to end. Review actual code and current provider configuration before making any statement about integration status.

## Required gates before external use

1. Confirm the correct partner, tenant, callback contract, ownership, data-processing basis, and permitted data fields with the owner.
2. Agree on separate scoped secrets, secure custody, rotation, replay protection, expiry, and callback verification; never record secret values in this repository or chat.
3. Test only against a partner sandbox with test credentials and synthetic data.
4. Verify consent, redaction, idempotency, audit records, failure handling, and data-retention/deletion behavior.
5. Obtain owner authorization for any real external communication or student-data transfer.

Status in the current review: **repository code present; provider/partner verification not performed; production status unknown**.
