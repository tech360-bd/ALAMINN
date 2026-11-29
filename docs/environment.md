# Environment and secret handling — review notes only

> **Not an authoritative deployment configuration.** This file replaces old environment instructions that included a named production domain, database URL/path, SMTP/provider examples, secret-generation output, and cPanel-specific deployment assumptions. Those values may be stale or wrong; they have been removed.

No production host, environment file, secret store, database, mail provider, or external service was accessed or changed during this review. The live environment, database provider, required variables, secret-injection mechanism, and configuration path remain unknown.

## Safe handling principles

- Review `src/lib/env.ts`, the active server entry point, provider clients, and tests at the exact release commit for current variable names and semantics. This document does not enumerate every supported variable.
- Keep database URLs, passwords, session/HMAC keys, cron tokens, bootstrap credentials, provider keys, and private keys in an owner-approved secret manager or platform injection facility. Never commit or paste values into shell history, process arguments, URLs, cron definitions, logs, docs, or chat.
- Use distinct high-entropy secrets for each purpose and environment. Generate and store them through the approved secret manager; do not publish sample outputs.
- Browser-exposed configuration (including framework variables with public prefixes) must contain no secrets. Treat connection strings and all unrecognized credentials as secret until reviewed.
- Verify file ownership, permissions, path, and injection precedence on the actual host before any use. Do not infer them from a historical example.
- Do not use a seed, health endpoint, production login, form submission, or cron job to discover required values; these can write records, send messages, trigger lockouts, or cause other side effects.

For repository-level database/migration review and evidence limitations, see [`PHASE-5-DATABASE.md`](./PHASE-5-DATABASE.md). No production configuration or secret value was verified here.
