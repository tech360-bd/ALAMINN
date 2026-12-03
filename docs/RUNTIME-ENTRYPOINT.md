# Runtime / Entrypoint

## Canonical runtime
- **Canonical env files:** `.env.config`, `.env.config.local` (no `$` expansion).
- **Legacy fallback:** `.env`, `.env.local` only when canonical files are absent; deprecated warning emitted.
- **Precedence:** process env > `.env.config.local` > `.env.config` > `.env.local` > `.env`.

## Entrypoints
- **Repo-root `server.js`**: canonical wrapper for VPS/cPanel/Docker. Loads env with canonical precedence, validates required production secrets, locates standalone server, installs bounded shutdown safety net, then requires Next standalone server.
- **`.next/standalone/server.js`**: Next-generated server. Docker wrapper hands off to it as `server.standalone.js`.

## Docker
- Dockerfile copies standalone output, renames standalone `server.js` to `server.standalone.js`, then copies repo-root `server.js` wrapper.
- `CMD ["node", "server.js"]` runs the wrapper.
- Provide required secrets via `env_file` or deployment secret manager. Do not hardcode secrets in compose YAML.

## Graceful shutdown
On SIGTERM/SIGINT the process drains before it exits:

1. `src/lib/shutdown.ts` (installed by `src/instrumentation.ts`, prepended so it runs first) marks the process as draining. `GET /api/health/ready` answers `503 {"reason":"shutting_down"}` from that moment, while `GET /api/health` stays `200`.
2. The Next.js standalone server's own handler stops accepting connections and waits for in-flight requests and `after()` callbacks, then exits with `128 + signal` (143 / 130). In-flight requests therefore finish instead of being cut off.
3. The application code no longer calls `process.exit()` on the normal path. It waits for `beforeExit` and disconnects Prisma if the event loop empties first; when Next ends the process itself the disconnect is skipped and the operating system releases the sockets.
4. Backstops: `src/lib/shutdown.ts` force-exits with code 1 after 8 s, and the repo-root `server.js` wrapper keeps its unref'd 10 s safety net. PM2 (`kill_timeout: 10000`) and `docker stop` (10 s default) send SIGKILL after 10 s, so the application budget must stay below that.
