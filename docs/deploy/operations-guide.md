# Historical deployment operations notes — retired

> **Not an approved or verified runbook.** Earlier versions contained a private-network host address, account and path assumptions, CI secret names, Tailscale ACL examples, environment-file edits, release-switch commands, production probes, and recovery steps. They are withdrawn because the active topology and authorization have not been established.

No production or private-network host, service, database, secret store, backup, release, or external integration was accessed or changed during this review. The address, host name, user, paths, keys, ports, CI settings, process manager, database provider, and active release shown in older revisions must not be treated as current facts.

Do not run commands from this file or earlier copies. Do not copy historical host values into GitHub settings, ACLs, shell commands, or deployment systems. A CI workflow or repository configuration is not proof that a host is active or that a production deployment is authorized.

An authorized owner must independently identify and verify the exact target, approved release mechanism, database/migration state, protected secret-injection path, and tested recovery plan before preparing a new environment-specific runbook. For repository database boundaries, see [`../PHASE-5-DATABASE.md`](../PHASE-5-DATABASE.md).
