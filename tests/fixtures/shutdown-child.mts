/**
 * Child process for tests/integration/shutdown-drain.test.ts.
 *
 * Serves one slow request and exercises the real signal handling of
 * src/lib/shutdown.ts. Two modes:
 *   - "next-like":  also installs a handler that mimics Next.js — stop
 *     accepting connections, wait for in-flight requests, then exit 128+signal.
 *   - "close-only": stops accepting connections on the signal but does not
 *     exit, so the process can only end through the shutdown sequence
 *     (drain → disconnect → natural exit) or its backstop.
 *   - "plain":      no other handler. The listening server keeps the event
 *     loop busy, so only the backstop can end the process.
 *
 * usage: node --import tsx tests/fixtures/shutdown-child.mts <mode> <holdMs>
 */
import { createServer } from "node:http";

import { isShuttingDown, setupShutdownHandlers } from "../../src/lib/shutdown";

const mode = process.argv[2] ?? "plain";
const holdMs = Number(process.argv[3] ?? "800");

setupShutdownHandlers();

const server = createServer((req, res) => {
  if (req.url === "/slow") {
    const drainingAtStart = isShuttingDown();
    setTimeout(() => {
      res.end(JSON.stringify({ finished: true, drainingAtStart, drainingAtEnd: isShuttingDown() }));
    }, holdMs);
    return;
  }
  res.end("ok");
});

server.listen(0, "127.0.0.1", () => {
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : 0;
  process.stdout.write(`READY ${port}\n`);
});

if (mode === "next-like" || mode === "close-only") {
  let closing = false;
  const cleanup = (signal: NodeJS.Signals) => {
    if (closing) return;
    closing = true;
    server.close(() => {
      process.stdout.write(`SERVER_CLOSED ${signal}\n`);
      if (mode === "next-like") process.exit(signal === "SIGINT" ? 130 : 143);
    });
  };
  process.on("SIGTERM", () => cleanup("SIGTERM"));
  process.on("SIGINT", () => cleanup("SIGINT"));
}
