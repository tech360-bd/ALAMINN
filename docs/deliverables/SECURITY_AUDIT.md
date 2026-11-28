# Security audit notes — source review only

> **Not a production security attestation.** Earlier revisions described deployed controls as active and included direct HTTP probes and attack-shaped requests against a public domain. Those claims and commands are withdrawn because the active deployment, target, and probe side effects were not verified.

No production URL, host, application, database, account, or external provider was accessed or changed during this review. The presence of controls in source code does not prove that a particular release is deployed or configured to use them.

## Scope boundary

This file records a repository-review boundary only. It does not assert current production protection, compliance, external scan results, network configuration, account security, backup state, or vulnerability-free status. Old response codes, checklists, control summaries, and “PASS” expectations are not current evidence.

Security tests, login attempts, form submissions, rate-limit checks, and malformed-payload probes may create data, send notifications, trigger lockouts, consume provider quota, or disrupt service. Do not run examples from prior versions against a live service. Any future verification must use an explicitly authorized isolated staging target, disposable data, test-only credentials, and a reviewed plan covering side effects and cleanup.

## Repository areas for a code-level review

- Request authentication and client-IP boundary: `src/proxy.ts`, `src/lib/auth/ratelimit.ts`, `src/lib/middleware/`.
- Outbound source fetching: `src/lib/uci/source-fetch.ts` and `src/lib/higher-study/`.
- Social-provider publishing and retry/recovery: `src/lib/social/publisher.ts`.
- Database, migration, and recovery boundaries: [`../PHASE-5-DATABASE.md`](../PHASE-5-DATABASE.md).
- Regression suites: `tests/unit/`, `tests/integration/`, and the explicitly disposable API harness `npm run test:disposable`.

These are pointers for review, not claims that controls are active in production. Local tests and repository settings do not verify the deployed topology or runtime behavior. Record future findings with the exact commit, test environment, evidence, limitations, and owner approval; redact secrets and sensitive data.
