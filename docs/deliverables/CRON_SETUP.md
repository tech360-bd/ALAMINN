# Scheduled-job notes — historical only

> **Not an approved scheduler configuration.** Earlier versions contained paste-ready cPanel cron entries, production HTTP requests, secret-bearing command lines, schedules, backup jobs, and endpoint status expectations. They are removed because neither the active scheduler nor job authorization, side effects, idempotency, database target, and secret-injection mechanism have been verified.

No production host, scheduler, cron entry, endpoint, database, backup, or external service was accessed or changed during this review. The current job inventory, schedule, authentication, job state, and backup automation are unknown. A repository endpoint or old checklist is not evidence that a job is active or safe.

Do not run commands copied from earlier versions. In particular, do not place a live `CRON_SECRET` in shell history, process arguments, URLs, cron entries, or logs. Do not invoke jobs against production from a test: they may send messages, mutate records, delete temporary data, trigger retries, or alter backup state.

Before configuring any future job, the authorized owner must review its current implementation, authentication, side effects, rate/concurrency limits and idempotency; verify the exact scheduler and target; choose an approved secret-injection mechanism; test with disposable data and mocked providers; and approve one job at a time. Backup scheduling and retention require a separate owner-approved policy and a proven isolated restore.

For repository-level database review, see [`../PHASE-5-DATABASE.md`](../PHASE-5-DATABASE.md). No production job, secret, scheduler, backup, or endpoint was verified here.
