# Service-isolation policy — inventory not verified

> **This file is a safety policy, not an active service inventory.** Older revisions listed domains, ports, hostnames, paths, and process-manager names for multiple services. Those details were not independently verified here and are removed to avoid disclosing or relying on stale infrastructure data.

No production or private-network host, service, database, process manager, deployment path, or credential was accessed or changed during this review. No current service ownership, port assignment, or isolation boundary has been verified.

## Mandatory boundary for repository work

- Do not connect to, restart, stop, reconfigure, deploy to, or modify any production or shared service as part of this repository task.
- Do not infer a target, owner, port, host, database, or deployment path from Git-tracked examples or a historical service list.
- Keep test databases and credentials disposable and isolated. Never reuse another project's credentials or database connection.
- Before any future infrastructure action, the owner must verify the exact target and authorization out of band and provide an approved environment-specific plan.

Repository source changes and local disposable tests do not require or authorize infrastructure access. No production operation was performed in this review.
