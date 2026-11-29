# Security verification status — repository evidence only

> This checklist replaces a legacy checklist whose system, credentials, production database, host, and test claims no longer match verified evidence. It is not a production-readiness certificate. No production server, database, secrets, backup, or third-party provider was accessed or changed in this review.

## Current local evidence

- Focused trusted-client-IP and operational-document tests: **39 passed**.
- Unit/lib tests: **70 files, 797 tests passed**.
- TypeScript typecheck: passed.
- ESLint: passed with **37 existing warnings**, zero errors.
- Disposable API/integration and security run: exited successfully; security script reported **22/22** in its isolated fixture. The script's individual response labels are not proof of production security properties.
- Trusted-IP code and checked-in proxy configs have unit/AST regression coverage. The actual client-to-proxy trust boundary and shared/multi-instance rate limiting remain unverified.
- Higher Study outbound collection uses a DNS-pinned HTTPS fetch boundary with redirect, size, timeout, and same-origin checks; local tests cover private-address rejection and safe consumer wiring. It is not evidence of production egress policy or provider permission.
- Social publishing stale claims are moved to operator review without automatic resend; isolated SQLite integration tests cover stale, refreshed, and concurrent activity paths. No external post was sent.

See [`docs/combined/SECURITY-FINDINGS-REMEDIATION.md`](docs/combined/SECURITY-FINDINGS-REMEDIATION.md) for remaining gaps and exact status distinctions.

## Required evidence before production security acceptance

- [ ] Review each reachable P0/P1 path and test the exact authorization boundary.
- [ ] Verify the deployed reverse-proxy chain overwrites trusted headers and cannot be bypassed by direct application access; test rate limiting across all replicas.
- [ ] Exercise supported MySQL/MariaDB behavior and concurrency using an isolated disposable database with synthetic data.
- [ ] Run browser/cache/session tests on supported browsers and devices.
- [ ] Verify outbound network policy, provider authentication, and data handling with approved test accounts only.
- [ ] Review a current dependency/advisory snapshot and attest any accepted residual risk.
- [ ] Independently verify backup and restore on an isolated copy before any production change.

Do not use this file to run deployment, database mutation, seed, backup/restore, credential rotation, or live security-probe commands. Production acceptance remains **NOT VERIFIED**.
