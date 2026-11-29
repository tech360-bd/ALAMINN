# `.htaccess` and web-server protection — historical notes only

> **Not a verified server configuration or production test guide.** Earlier revisions assumed cPanel/Apache/Passenger paths and encouraged HTTP probes against a named live domain. Those assumptions and commands are withdrawn because the active edge proxy, host, document root, and deployed files have not been verified.

No production host, web server, domain, document root, proxy, application, or public endpoint was accessed or changed during this review. The checked-in `.htaccess` files do not establish what configuration is active or whether Apache processes them in the deployed topology.

Do not create probe files on a live host or run curl checks, upload files, change permissions, or alter server rules from earlier copies of this document. Testing access controls can expose files, leave artifacts, trigger caching, or disturb a live service. A source rule is not proof that an edge proxy or Passenger instance applies it.

For a future authorized review, first identify the actual server and document roots out of band; inspect the loaded configuration and rule order; use an isolated staging host with synthetic files; test both allowed and denied paths; and obtain owner approval before any live change. Keep private uploads, backups, environment files, and source outside any public document root using the verified hosting mechanism.

This file intentionally contains no host paths, production domain, probe commands, or permission-changing instructions. Repository configuration is review material only; current deployment behavior remains unverified.
