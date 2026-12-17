/**
 * Universal Messaging Channel (UMC) — service entry point.
 * Real-time chat channel + REST API + compliance control plane for the
 * Universal Enterprise AI Calling Center. Open-source-first; provider
 * selection is environment-driven; no identity is hard-coded.
 */
import { loadEnvConfig } from '../../src/lib/load-env';
loadEnvConfig();

import { createServer } from 'node:http';
import { config } from './src/config';
import { adapters } from './src/adapters/registry';
import { sendMessage } from './src/lib/engine';
import { initRealtime } from './src/lib/realtime';
import { startScheduler } from './src/lib/scheduler';
import { handleApi } from './src/lib/routes';
import { db } from './src/db';
import { resolveBindHostname } from '../_shared/bun-shim';

// Bind the engine into the MessagingChannel adapter (adapter principle:
// everything enters through one audited send path).
adapters.messaging.bindSend?.(sendMessage);

const httpServer = createServer(async (req, res) => {
  try {
    const method = req.method ?? 'GET';
    const url = new URL(req.url ?? '/', 'http://local');
    if (url.pathname === '/health' && method === 'GET') {
      try {
        await db.$queryRaw`SELECT 1`;
        res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
        res.end(JSON.stringify({ status: 'healthy', service: 'messaging-channel', timestamp: new Date().toISOString() }));
      } catch {
        res.writeHead(503, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify({ status: 'unhealthy', service: 'messaging-channel' }));
      }
      return;
    }
    const max = 2_200_000;
    const declaredLen = Number.parseInt(String(req.headers['content-length'] ?? ''), 10);
    if (Number.isFinite(declaredLen) && declaredLen > max) {
      res.writeHead(413, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ error: 'Payload too large' }));
      return;
    }
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const part of req) {
      const chunk = Buffer.from(part);
      size += chunk.length;
      if (size > max) { res.writeHead(413).end(); return; }
      chunks.push(chunk);
    }
    const incomingContentType =
      typeof req.headers['content-type'] === 'string' && req.headers['content-type'].trim()
        ? req.headers['content-type']
        : 'application/json';
    const headers = new Headers({ 'content-type': incomingContentType });
    if (req.headers.cookie) headers.set('cookie', req.headers.cookie);
    if (typeof req.headers.origin === 'string') headers.set('origin', req.headers.origin);
    if (typeof req.headers['x-real-ip'] === 'string') headers.set('x-real-ip', req.headers['x-real-ip']);
    if (typeof req.headers['x-request-id'] === 'string') headers.set('x-request-id', req.headers['x-request-id']);
    const upstream = new Request(`http://local${url.pathname}${url.search}`, {
      method,
      headers,
      // Preserve raw bytes so binary/multipart payloads are never corrupted by UTF-8 transcoding.
      body: size && method !== 'GET' && method !== 'HEAD' ? new Uint8Array(Buffer.concat(chunks)) : undefined,
    });
    const result = await handleApi(upstream);
    const outContentType = result.headers.get('content-type') || 'application/json';
    res.writeHead(result.status, {
      'Content-Type': outContentType,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    });
    const nullBody = result.status === 204 || result.status === 205 || result.status === 304 || method === 'HEAD';
    res.end(nullBody ? undefined : Buffer.from(await result.arrayBuffer()));
  } catch (err) {
    console.error('[umc] request error', err instanceof Error ? err.message : String(err));
    if (!res.headersSent) {
      res.writeHead(500, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    }
    res.end(JSON.stringify({ error: 'Internal server error' }));
  }
});

httpServer.requestTimeout = 15_000;
httpServer.headersTimeout = 10_000;
httpServer.maxRequestsPerSocket = 100;

initRealtime(httpServer);

async function boot(): Promise<void> {
  if (process.env.MINI_SERVICE_NO_LISTEN === '1') return;
  const host = resolveBindHostname(process.env.MINI_SERVICE_HOST || process.env.MINI_SERVICE_BIND_HOST || '127.0.0.1');
  await adapters.messaging.start();
  await db.$connect();
  httpServer.listen(config.port, host, () => {
    startScheduler();
    console.log(`[umc] messaging-channel service listening on ${host}:${config.port}`);
    console.log(`[umc] providers: messaging=${adapters.messaging.provider} moderation=${adapters.moderation.provider} console=${adapters.console.provider} telephony=${adapters.telephony.provider} translation=${config.translationProvider}`);
    console.log('[umc] telephony transport: none configured (dial attempts are refused, never simulated)');
  });
  const shutdown = () => {
    httpServer.close(() => {
      void db.$disconnect().finally(() => process.exit(0));
    });
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

boot().catch((err) => {
  console.error('[umc] boot failed', err);
  process.exit(1);
});
