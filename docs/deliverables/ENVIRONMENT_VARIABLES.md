# Environment-variable handling — historical notes only

> **This file is not an authoritative environment inventory or deployment configuration.** Earlier versions described an unverified cPanel account, domain, database, filesystem paths, provider requirements, seed procedure, and generated secret examples. Those values and claims have been removed. Inspect the current application code and approved secret manager for authoritative names and behavior.

No production environment file, host, database, secret store, or service was accessed or changed during this review. The live provider, environment-injection mechanism, required variable set, file locations, and secret values are unknown.

## Safe handling principles

- Treat all connection strings, signing keys, API credentials, SMTP passwords, bootstrap credentials, tokens, and private keys as secrets. Keep them out of Git, issue text, command arguments, shell history, URLs, cron entries, logs, and support messages.
- Use an owner-approved secret manager or platform environment-injection facility. Do not copy values from historical examples or assume a checked-in deployment file is the active source.
- Keep secrets server-side. Browser-exposed variables (for example, framework variables prefixed with `NEXT_PUBLIC_`) must contain no credentials or confidential data.
- Use unique, high-entropy secrets per purpose and environment. Generate/store them directly with the approved secret-management tool; do not paste generated values into this repository.
- Protect environment files and backups with least-privilege ownership, access controls, encryption, and approved retention. Their paths and file modes must be verified on the actual host before use.
- Confirm current requirements by reviewing `src/lib/env.ts`, server entry points, provider integrations, and tests at the exact release commit. Do not seed or run health checks against production just to discover required values.

For database-connection and migration safety, see [`../PHASE-5-DATABASE.md`](../PHASE-5-DATABASE.md). That document does not verify live environment values or authorize production changes. This file intentionally contains no secret values, hostnames, connection strings, or commands for inspecting a production environment.
