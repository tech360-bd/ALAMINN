# cPanel configuration notes — historical only

> **Unverified historical material; not an approved hosting configuration.** Earlier versions described specific account paths, domain names, Node versions, environment-file locations, Passenger behavior, logs, restart files, and cPanel screens. These assumptions have not been confirmed against an active host and conflict with other repository deployment descriptions.

No production host, cPanel account, application, environment file, proxy, database, or service manager was accessed or changed during this review. The active host, application root, domain, Node runtime, Passenger version, startup file, environment injection, logs, and restart mechanism remain unknown.

All former shell commands, restart instructions, file paths, and cPanel settings are removed. Do not use an earlier copy to edit environment variables, permissions, startup files, or services, or to probe a live domain. Never infer a production path, account, database, or process manager from a checked-in example.

An authorized operator must verify the actual provider and settings out of band, use the provider's current documentation, review secret storage and file access, and create a host-specific change plan with owner approval. For repository-level database safety and current evidence gaps, see [`../PHASE-5-DATABASE.md`](../PHASE-5-DATABASE.md).
