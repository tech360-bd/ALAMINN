# Historical server operations notes — withdrawn

> **Not an approved or verified operations runbook.** Earlier revisions named a specific private-network host, checkout path, listening port, running build, environment-file state, and deployment/migration procedure. Those details have not been independently confirmed and must not be treated as facts about an active server.

No production or private-network host, process, environment file, database, backup, or external service was accessed or changed during this review. No migration or live verification was performed. The former IP address, host, filesystem paths, ports, Git SHAs, environment observations, and status table are removed to avoid disclosing or reinforcing unverified operational details.

Do not use earlier copies of this runbook to connect to a host, edit its environment, start a process, deploy code, run migrations, seed data, or alter a database. If a future operation is authorized, the system owner must verify the target and current release out of band, inspect the real migration ledger, approve the precise action, and rehearse recovery on an isolated target first.

See [`PHASE-5-DATABASE.md`](./PHASE-5-DATABASE.md) for code-level database findings and the explicit boundary between local/CI evidence and unverified live state. This file intentionally provides no host-specific commands.
