# Deployment baseline — repository artifacts only

The checkout contains multiple deployment, proxy, container, and service configurations, some of which disagree. They can be reviewed as source files, but do not identify the active production or staging topology. The reverse-proxy trust boundary, operating system, host, database provider/schema/history, secrets, TLS termination, backup, restore, rollback, current release, and service status are unverified.

No host or live service was accessed or changed. Do not infer the existence or health of a deployment from a workflow, host path, private IP, service file, port, site URL, or documentation statement. Any separately authorized operation needs out-of-band target identification, owner approval, isolated migration/recovery rehearsal, and independent evidence.

For current local verification and limits, see [`IMPLEMENTATION-STATUS.md`](IMPLEMENTATION-STATUS.md) and [`PHASE-5-DATABASE.md`](../PHASE-5-DATABASE.md). This file contains no deploy or service-control commands.
