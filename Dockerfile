# ═══════════════════════════════════════════════════════════════════
#  Alaminn.info — Production Dockerfile (multi-stage)
#  Builds the Next.js standalone output and runs it on Node.js 22.22.3.
#  Supports both SQLite (`DATABASE_PROVIDER=sqlite`, `file:/app/db/custom.db`)
#  and MySQL/MariaDB (`DATABASE_PROVIDER=mysql`, `mysql://...`) via
#  `prisma.release.config.mjs` + matching generated Prisma client +
#  fail-closed startup validation in `server.js`.
#
#  Build for SQLite (default):
#    docker build -t alaminn:sqlite .
#  Build for MySQL/MariaDB:
#    docker build --build-arg DATABASE_PROVIDER=mysql -t alaminn:mysql .
# ═══════════════════════════════════════════════════════════════════

ARG DATABASE_PROVIDER=sqlite

# ── Stage 1: deps ──────────────────────────────────────────────────
FROM node:22.22.3-bookworm-slim AS deps
WORKDIR /app

COPY package.json package-lock.json ./
COPY scripts/prisma-generate.mjs ./scripts/
COPY prisma/schema*.prisma ./prisma/
# Generate SQLite client first for the ephemeral static-generation build step.
RUN DATABASE_PROVIDER=sqlite npm ci --no-audit --no-fund && npm cache clean --force

# ── Migration image (explicit operation via `prisma.release.config.mjs`) ──
FROM node:22.22.3-bookworm-slim AS migrator
ARG DATABASE_PROVIDER=sqlite
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
COPY --from=deps --chown=node:node /app/node_modules ./node_modules
COPY package.json prisma.config.ts prisma.config.mysql.ts prisma.release.config.mjs ./
COPY prisma ./prisma
COPY scripts/prisma-generate.mjs scripts/database-catalog.mjs scripts/release-backup.mjs scripts/check-env.mjs scripts/secret-validation.cjs ./scripts/
COPY src/lib/load-env.ts src/lib/database-url.ts ./src/lib/
RUN set -eu; \
    case "${DATABASE_PROVIDER}" in \
      sqlite|mysql) ;; \
      *) echo "ERROR: Unsupported DATABASE_PROVIDER='${DATABASE_PROVIDER}' (expected sqlite or mysql)" >&2; exit 1 ;; \
    esac; \
    node scripts/prisma-generate.mjs generate "${DATABASE_PROVIDER}"; \
    grep -q "provider = \"${DATABASE_PROVIDER}\"" node_modules/.prisma/client/schema.prisma; \
    chown -R node:node node_modules/.prisma
RUN mkdir -p db storage/backups && chown -R node:node db storage
USER node
CMD ["npm", "run", "db:migrate:release"]

# ── Stage 2: builder ───────────────────────────────────────────────
FROM migrator AS builder
ARG DATABASE_PROVIDER=sqlite
USER root
COPY . .

# Build Next.js (standalone output) using an ephemeral initialized SQLite schema
# for static generation, then swap in the target DATABASE_PROVIDER Prisma client
# into `.next/standalone/node_modules/.prisma/client` and verify parity.
ENV NEXT_TELEMETRY_DISABLED=1
RUN set -eu; \
    TARGET_PROVIDER="${DATABASE_PROVIDER}"; \
    case "${TARGET_PROVIDER}" in \
      sqlite|mysql) ;; \
      *) echo "ERROR: Unsupported DATABASE_PROVIDER='${TARGET_PROVIDER}' (expected sqlite or mysql)" >&2; exit 1 ;; \
    esac; \
    node scripts/prisma-generate.mjs generate sqlite; \
    export NODE_ENV="development" \
      NODE_OPTIONS="--max-old-space-size=3072" \
      DATABASE_URL="file:/tmp/build.db" \
      JWT_SECRET="$(openssl rand -hex 32)" \
      AUTH_SECRET="$(openssl rand -hex 32)" \
      SESSION_SECRET="$(openssl rand -hex 32)" \
      CRON_SECRET="$(openssl rand -hex 32)" \
      INTEGRATION_ENCRYPTION_KEY="$(openssl rand -hex 32)" \
      MFA_ENCRYPTION_KEY="$(openssl rand -hex 32)" \
      INTERNAL_SERVICE_SECRET="$(openssl rand -hex 32)"; \
    DATABASE_PROVIDER="sqlite" npx --no-install prisma migrate deploy --config prisma.release.config.mjs && \
    DATABASE_PROVIDER="sqlite" NODE_ENV=production npm run build && \
    rm -f /tmp/build.db /tmp/build.db-journal /tmp/build.db-wal /tmp/build.db-shm; \
    if [ "${TARGET_PROVIDER}" = "mysql" ]; then \
      node scripts/prisma-generate.mjs generate mysql; \
      rm -rf .next/standalone/node_modules/.prisma/client; \
      mkdir -p .next/standalone/node_modules/.prisma; \
      cp -R node_modules/.prisma/client .next/standalone/node_modules/.prisma/client; \
    fi; \
    grep -q "provider = \"${TARGET_PROVIDER}\"" .next/standalone/node_modules/.prisma/client/schema.prisma

# ── Stage 3: runner (final, minimal image; fails closed without DATABASE_URL) ──
FROM node:22.22.3-bookworm-slim AS runner
ARG DATABASE_PROVIDER=sqlite
WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates && rm -rf /var/lib/apt/lists/*

ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV PORT=3000
ENV HOSTNAME=0.0.0.0
ENV DATABASE_PROVIDER=${DATABASE_PROVIDER}

RUN usermod --login nextjs node && groupmod --new-name nextjs node

COPY --from=builder --chown=nextjs:nextjs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nextjs /app/.next/static ./.next/static
COPY --from=builder --chown=nextjs:nextjs /app/public ./public
COPY --from=builder --chown=nextjs:nextjs /app/prisma ./prisma
COPY --from=builder --chown=nextjs:nextjs /app/prisma.release.config.mjs ./prisma.release.config.mjs
COPY --from=builder --chown=nextjs:nextjs /app/scripts/check-env.mjs /app/scripts/database-catalog.mjs /app/scripts/release-backup.mjs /app/scripts/secret-validation.cjs ./scripts/

COPY --from=deps --chown=nextjs:nextjs /app/node_modules/dotenv ./node_modules/dotenv

RUN mv ./server.js ./server.standalone.js
COPY --chown=nextjs:nextjs server.js ./server.js

RUN mkdir -p storage/logs storage/backups storage/temporary storage/exports storage/uploads/public storage/uploads/private db/backups && \
    chown -R nextjs:nextjs storage db

USER nextjs

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
    CMD node -e "fetch('http://127.0.0.1:3000/api/health/ready').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "server.js"]
