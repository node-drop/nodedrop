# Resolve all workspace manifests together so the frozen lockfile is reproducible.
FROM oven/bun:1.3.14-slim AS deps
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates openssl && rm -rf /var/lib/apt/lists/*
COPY package.json bun.lock ./
COPY packages/config ./packages/config
COPY packages/types ./packages/types
COPY packages/utils ./packages/utils
COPY packages/node-sdk ./packages/node-sdk
COPY cli/package.json ./cli/
COPY installer/package.json ./installer/
COPY frontend/package.json ./frontend/
COPY backend/package.json ./backend/
RUN bun install --frozen-lockfile
RUN bun run build:shared

FROM deps AS frontend-builder
WORKDIR /app/frontend
COPY frontend/ ./
ARG VITE_API_URL=/api
ENV VITE_API_URL=$VITE_API_URL
RUN bun run build

FROM oven/bun:1.3.14-slim AS production
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends curl ca-certificates openssl && rm -rf /var/lib/apt/lists/* && groupadd -g 1001 bunuser && useradd --create-home -g 1001 -u 1001 bunuser
COPY --from=deps /app/ ./
COPY backend/src ./backend/src
COPY backend/official-nodes ./backend/official-nodes
COPY backend/tsconfig.json backend/drizzle.config.ts ./backend/
COPY --from=frontend-builder /app/frontend/dist ./backend/public
ARG GIT_SHA=unknown
ARG BUILD_DATE=unknown
ARG VERSION=unknown
ENV GIT_SHA=$GIT_SHA BUILD_DATE=$BUILD_DATE APP_VERSION=$VERSION NODE_ENV=production
RUN mkdir -p /app/custom-nodes /app/temp/uploads /app/temp/extract /app/logs /app/backend/custom-nodes /app/backend/logs /app/backend/git-repos /app/backend/temp && chown -R bunuser:bunuser /app/custom-nodes /app/temp /app/logs /app/backend/custom-nodes /app/backend/logs /app/backend/git-repos /app/backend/temp
USER 1001:1001
WORKDIR /app/backend
EXPOSE 5678
HEALTHCHECK --interval=30s --timeout=10s --start-period=60s --retries=5 CMD curl -fsS http://127.0.0.1:5678/health || exit 1
CMD ["sh", "-c", "bun run db:migrate && exec bun src/index.ts"]
