# Running NodeDrop with Docker

The API serves the Vite frontend and HTTP endpoints on **5678**. Source Compose starts PostgreSQL 15 with pgvector and Redis 7 on the private Compose network. By default the API also runs an embedded execution worker. The optional worker override creates one separate, headless process.

The current build and publish workflow targets Linux amd64. Other architectures and a published upgrade still need verification.

## Prepare a fresh installation

Use Docker Compose v2 from the repository root. Tests use Compose 2.40.3 with support for `!override`. Check for an existing installation, project name, container names, volumes and port conflicts first. For upgrades see the recovery section below.

Put the following settings in a private, untracked `.env` file or supply them through your deployment secret manager.

| Setting | Value |
| --- | --- |
| `POSTGRES_PASSWORD` | New random URL-safe database password. Compose interpolates this into a connection URL. |
| `BETTER_AUTH_SECRET` | Unique random value with at least 32 characters. |
| `CREDENTIAL_ENCRYPTION_KEY` | Exactly 64 hexadecimal characters. Preserve this key with your recovery materials. |
| `JWT_SECRET` | Separate random secret. |
| `PUBLIC_URL` | Exact public HTTPS origin without a trailing slash. Use `http://localhost:5678` only for local testing. |
| `DISABLE_REGISTRATION` | Set to `true` for closed access. Provision an owner in a private environment before exposing the service. |
| `SMTP_HOST`, `SMTP_FROM` | Required for password reset delivery. Configure the mail server and verified sender on the API. Links use `PUBLIC_URL` and expire after 30 minutes. |
| `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD` | Port 587 uses STARTTLS by default. Port 465 uses implicit TLS. Set both username and password when authentication is required. |
| `TRUSTED_PROXY_HOST` | Optional private hostname or IP address of the immediate ingress proxy. Leave empty for direct access. Restart the API when the proxy address changes. |
| `EXECUTION_WORKER_CONCURRENCY` | Optional positive integer per worker, default 5. `auto` uses available CPU parallelism. |

For a fresh deployment generate each secret independently, for example with `openssl rand -hex 32`. Preserve the same secrets across replicas and restarts. The source Compose files derive `DATABASE_URL`, `REDIS_URL`, `BETTER_AUTH_URL`, `FRONTEND_URL` and `CORS_ORIGIN`. The explicit production commands below keep the database and Redis ports internal. Plain `docker compose up` also reads the development override, which publishes 5432 and 6379 on loopback. The default HTTP mapping publishes port 5678 on all interfaces. Restrict it to a trusted network or use a loopback binding behind a local reverse proxy. Terminate TLS at the proxy and forward WebSocket upgrades.

## Start from source

Choose one mode. Use the same Compose files and project name for subsequent commands. The API applies migrations automatically before starting the server. Check that the migration user can install the vector extension and create functions.

### Default hybrid mode

```sh
docker compose -f docker-compose.yml config --quiet
docker compose -f docker-compose.yml up --build -d --wait --wait-timeout 180
docker compose -f docker-compose.yml ps
```

### Dedicated worker test mode

```sh
docker compose -f docker-compose.yml -f docker-compose.workers.yml config --quiet
docker compose -f docker-compose.yml -f docker-compose.workers.yml up --build -d --wait --wait-timeout 180
docker compose -f docker-compose.yml -f docker-compose.workers.yml ps
```

The override sets the API to `WORKER_MODE=api-only` and runs `bun src/worker.ts` from `/app/backend` in the worker. Verify the worker independently. A healthy API can accept jobs while all workers are stopped. Dedicated REST and editor requests cannot force direct execution. Standalone previews and polling checks also need an available worker. A preview timeout does not guarantee that an external operation stopped.

Use dedicated mode for testing the [supported graph types](tests/graph-parity.mjs). A workflow needs one connected start and no cycles. Conditional branches and ordered joins are supported. A loop needs separate linear body and completion paths. Timed waits require a saved linear workflow without a loop. Unsupported graphs fail before dispatch. Keep hybrid mode available for trusted self-hosting and direct development runs until the [release checks](.github/workflows/checks.yml) pass.

## Verify the installation

```sh
curl -fsS http://127.0.0.1:5678/livez
curl -fsS http://127.0.0.1:5678/readyz
curl -fsS http://127.0.0.1:5678/health
```

- Liveness checks that the HTTP process responds. Readiness and health check startup, node discovery, the database, queue and the embedded worker where required. Expect HTTP 503 on a required dependency outage.
- In dedicated mode the API reports a null worker. The worker has no HTTP port. Its health check reads the modification time of `/tmp/worker-heartbeat` and rejects a missing file or one older than 30 seconds. The heartbeat contains the worker identity, effective concurrency, active jobs and completion counters.
- Verify login with a test owner, create an inactive manual-trigger workflow and compare the completed execution with its saved history. Inspect logs privately and redact sensitive fields before sharing.

To test a candidate in a disposable project with an isolated database, Redis and synthetic accounts, use Node 22+ and Docker.

```sh
docker build -t nodedrop-candidate:local .
node tests/production-smoke.mjs nodedrop-candidate:local
node tests/production-smoke.mjs nodedrop-candidate:local --parity
node tests/production-smoke.mjs nodedrop-candidate:local --wait
node tests/production-smoke.mjs nodedrop-candidate:local --triggers
node tests/production-smoke.mjs nodedrop-candidate:local --provider-cancel
node tests/production-smoke.mjs nodedrop-candidate:local --schema
node tests/production-smoke.mjs nodedrop-candidate:local --isolation
node tests/production-smoke.mjs nodedrop-candidate:local --catalog
node tests/production-smoke.mjs nodedrop-candidate:local --alerts
node tests/production-smoke.mjs nodedrop-candidate:local --pilot
node tests/production-smoke.mjs nodedrop-candidate:local --capacity
node tests/installer-smoke.mjs
npm ci --prefix tests/browser --ignore-scripts
node tests/browser/node_modules/playwright/cli.js install chromium
node tests/production-smoke.mjs nodedrop-candidate:local --browser
```

Use the [operations guide](ops/README.md) to configure local encrypted backups, alert mail, recovery checks and the upgrade drill. The alert drill requires the locked backend dependencies on the test host.

## Published images

The registry path is `ghcr.io/node-drop/nodedrop`. For a published hybrid deployment, set `NODEDROP_VERSION` to a verified release tag and check its digest against the release record. Validate the matching database version and migration path in staging first. The source candidate in the verification record has no published tag.

```sh
docker compose -f docker-compose.published.yml config --quiet
docker compose -f docker-compose.published.yml pull
docker compose -f docker-compose.published.yml up -d --wait --wait-timeout 180
```

### Verify the image and generated installer

Run on a disposable Linux amd64 Docker host with Compose 2.40.3 or compatible, Node 22 and the test dependencies. From the repository root, build once and use that image for each drill. The installer check creates two temporary hybrid stacks, one from published Compose and one from the generated installer. It checks the queue and embedded worker separately from HTTP health. The staging check requires a prebuilt image and an independent worker.

```sh
docker build -t nodedrop-candidate:local .
node tests/installer-smoke.mjs nodedrop-candidate:local
node tests/staging-smoke.mjs nodedrop-candidate:local
node tests/production-smoke.mjs nodedrop-candidate:local
node tests/production-smoke.mjs nodedrop-candidate:local --isolation
```

The published hybrid compatibility check on 17 December 2026 used the following older release. It verifies clean startup only. Use the candidate for the new authorization and migration tests.

```sh
image=ghcr.io/node-drop/nodedrop@sha256:cec7a2c335c9f884829607409bf9d44ec5b239fad243d5d2abfe06a4329db4cf
docker pull "$image"
node tests/installer-smoke.mjs "$image"
```

Both hybrid configurations supply `WORKER_MODE=hybrid`, `REDIS_URL=redis://redis:6379`, `REDIS_HOST=redis` and `REDIS_PORT=6379` for compatibility. Keep PostgreSQL 5432 and Redis 6379 private. For multiple API replicas set `ENABLE_SOCKET_REDIS_ADAPTER=true` on each API with the same Redis service. Use sticky sessions for polling transports. Verify revocation from another replica before accepting traffic.

For the Code node, see [isolated execution](ops/README.md#isolated-code-execution). It requires a separate runner in every mode. Leave it disabled on public installations. Register the exact HTTPS editor origin plus `/oauth/callback` for each OAuth client. Cloud uses the workspace host. Pending authorizations expire after ten minutes and require the same Redis instance and encryption key on every replica.

## Storage, upgrade and recovery

PostgreSQL and Redis use `postgres_data` and `redis_data`. The API and workers run as UID/GID 1001 and mount `custom_nodes_data`, `temp_data` and `logs_data` under `/app/backend`. Inventory any additional Git repositories and uploaded assets before replacing containers. Use private storage for persistent data and keep the Docker socket off application containers.

1. Record the current image digest, environment, database major version, volume names and migration journal. Stop new submissions, drain workers and record pending jobs and waits.
2. Take an encrypted database backup and preserve required assets, queue state and keys. Verify restoration on an isolated network. For a database without pgvector, rehearse the move to a compatible PostgreSQL build before changing the service. Never attach a newer PostgreSQL major version directly to an old data directory.
3. Rehearse the upgrade with the candidate image on the restored copy. Check workspaces, credentials, schedules, history and a manual run. Keep external effects disabled during the rehearsal.
4. If startup fails, inspect service status and local migration logs. Check origin, secret formats, database permissions and volume ownership. Preserve the existing volumes. For incompatible schema changes restore the last verified database and matching image together. Reconcile pending work before resuming traffic.

See the [deployment checklist](backend/docs/PRODUCTION_DEPLOYMENT_CHECKLIST.md) for additional release checks.
