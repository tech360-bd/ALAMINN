# Higher Study — source-code overview (not live acceptance)

> This note describes checked-in routes and data structures only. Previous versions incorrectly characterized the feature as production-verified and included `db push`/seed instructions. Those claims and instructions are withdrawn. No live catalogue, referral partner, production database, or external provider was verified or changed in this review.

## Local implementation map

- Public pages and route handlers live under `src/app/higher-study/` and `src/app/api/v1/higher-study/`.
- Domain logic and collection utilities live under `src/lib/higher-study/`.
- Prisma models and provider-specific migration histories are under `prisma/`.
- Source collection must use the approved HTTPS/DNS-pinned fetch boundary in `src/lib/uci/source-fetch.ts`; robots restrictions fail closed when permission is unknown.
- External referrals and provider callbacks are not considered successful until the implementation records a verified response from the relevant party. The existence of a route or token utility is not evidence of an operational partner integration.

## Data and authorization

The checked-in schemas describe catalogue, referral, review, and monitoring records. Their contents, production row counts, ownership rules, migration history, and current provider are not inferred from the schema. Use source and tests for implementation details; preserve existing user data and IDs. Any schema change requires separate SQLite/MySQL review and rehearsal on isolated disposable databases before an authorized rollout.

## Safe verification boundary

Use unit tests and `npm run test:disposable` with its generated local fixture. Do not run `db:push`, seed scripts, collection jobs, approval/import actions, provider callbacks, security probes, or production commands against a shared or live database/service. This document includes no deployment or database-mutation commands.
