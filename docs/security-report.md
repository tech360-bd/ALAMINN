# Historical security-test artifact — not current acceptance evidence

> **Status:** withdrawn as a security acceptance report. The previous version recorded 22 checks against a localhost development target and labeled all probes PASS, including SSRF and command-injection probes whose observed response was HTTP 200. A 200 status alone does not prove the absence of a vulnerability. The displayed 22/22 result did not verify production, staging, deployed headers, provider behavior, backup/restore, or the individual security properties claimed. Do not use its pass count as a release gate.

No live service was accessed by this replacement. This file contains no executable commands or target host. Current evidence and limitations are maintained in:

- [`combined/SECURITY-FINDINGS-REMEDIATION.md`](combined/SECURITY-FINDINGS-REMEDIATION.md)
- [`combined/TEST-AND-ACCEPTANCE-REPORT.md`](combined/TEST-AND-ACCEPTANCE-REPORT.md)
- [`combined/IMPLEMENTATION-STATUS.md`](combined/IMPLEMENTATION-STATUS.md)

Disposable test results are local-only. MySQL/MariaDB, active proxy topology, direct-origin denial, shared rate limiting, browser acceptance, live providers, staging, production, backups, restores, and rollback remain unverified. Do not use production credentials or databases for tests.
