# Local validation setup

> This is a local-development note, not an installation or deployment guide for any shared environment. Never load a production `.env`, use a shared database, or run a seed/migration/restore command against an existing database. The live deployment topology and state are unknown from this checkout.

## Prerequisites

- The Node.js version declared by `.nvmrc` / `package.json`.
- npm and the checked-in `package-lock.json`.
- A free local test port for the disposable API fixture (port 3000; SMTP fixture uses 25253).

## Safe validation

1. Install the lockfile dependencies with `npm ci --no-audit --no-fund`.
2. Run static checks (`npm run typecheck`, `npm run lint`) and local unit tests (`npm run test:unit`).
3. For API/integration and security checks, use only `npm run test:disposable`. Its fixture creates a fresh SQLite database under the system temporary directory, generates test-only credentials, starts a local server, and removes the fixture on exit. Do not pass a custom database URL to the fixture.
4. For schema work, use the documented SQLite/MySQL migration replay and parity tests on newly created disposable databases only. A successful local replay is not approval or evidence of MySQL/production compatibility.

The repository does not provide approved production installation, bootstrap, migration, or service-control instructions here. Any such work needs an owner-authorized, environment-specific plan and independent review.
