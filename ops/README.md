# Local recovery and worker monitoring

These commands target the checked-out Compose deployment with PostgreSQL 15, Redis 7 and dedicated workers. The demo currently uses an embedded worker. Do not point the worker check at it. No schedule is installed by the smoke tests.

## Encrypted local backups

Use Node 22+ and PostgreSQL client tools for the server version. Run as a dedicated OS user. Set the normal PostgreSQL client variables (`PGHOST`, `PGPORT`, `PGUSER`, `PGDATABASE`, `PGPASSFILE`) in a protected environment. Use a private directory on a persistent local disk outside the checkout for `BACKUP_DIR` with mode 0700 or equivalent ACLs. Restrict its parent as well. Set `BACKUP_KEY` to an independent, randomly generated 32-byte value encoded as 64 hex characters. Keep the key and version history separately in the installation secret store. Retain the application credential encryption key and authentication secrets paired with each database snapshot. Do not print, commit or include these keys in the backup.

Run `node ops/database-backup.mjs backup` every 12 hours. The program validates a PostgreSQL custom archive, encrypts it with AES-256-GCM and verifies the stored copy before pruning. The default `BACKUP_KEEP=14` retains seven days at that frequency. This implementation buffers a maximum 256 MiB dump and needs several times that space in RAM. Monitor exit codes, available disk and the latest verified backup age. Investigate failures immediately and escalate before the 24-hour recovery point limit.

The Compose host can use the database container's PostgreSQL tools without exposing a port. Set an explicit `COMPOSE_PROJECT_NAME`, absolute `COMPOSE_FILE` and `PGDATABASE=node_drop`. Append `--compose` to backup and restore commands for this mode. This requires access to the project Docker daemon and assumes the service is named `postgres` with role `postgres`. Keep the backup key in a protected host environment. The command removes it from the child process environment.

Use a private local filesystem with hard links. The backup command flushes the encrypted temporary file and authenticates it before creating the final name. Incomplete files and symlinks are excluded from retention. The timestamp records the start of the dump. Run `node ops/database-backup.mjs check` to authenticate the latest archive and check that its timestamp is less than 24 hours old. An empty directory, future timestamp, stale snapshot, invalid key or damaged newest archive fails the check. Alert on any nonzero exit. Continue running restore drills to check the contents.

Sample Linux crontab entries for an operator account with environment supplied by the scheduler, Node on PATH and a private writable lock directory. Use a single scheduler. Adapt the installation paths and run the jobs manually first. These examples use host PostgreSQL tools.

```cron
15 0,12 * * * cd /srv/nodedrop && flock -n /var/lib/nodedrop/backup.lock node ops/database-backup.mjs backup
45 * * * * cd /srv/nodedrop && node ops/database-backup.mjs check
* * * * * cd /srv/nodedrop && flock -n /var/lib/nodedrop/monitor.lock node ops/health-monitor.mjs
```

Local storage is the agreed pilot scope. Losing the host can still lose every copy. The dump excludes Redis, PostgreSQL roles, persistent files and installation secrets. Inventory required user files, mounts, Git mirrors and external providers separately before production. Portable workflow exports omit credential secrets and may still contain private text.

## Credential portability and offline rotation

A portable JSON export contains credential names, types and IDs. It omits the credential store's encrypted values and keys. Treat every export as private because workflow inputs, variables and example data can contain user-entered secrets. Imported workflows are inactive. Select or create the correct destination credentials and validate them before activation. A full database restore instead needs its original credential key. A backup archive key cannot decrypt credential records.

The import API accepts version 1.0.0 files. The browser drops credential bindings by default. To reconnect explicitly through the API, send `options.credentialBindings` separately from `data` on `POST /api/backup/import`. Map each source credential ID to a credential of the same type owned by the importing user in the destination workspace. Never take this selection from the backup file. The API checks registered node credential fields, legacy credential arrays, top-level credential ID fields and workflow, target workflow, variable and environment ID parameters. Review custom parameters, embedded expressions and literal provider URLs before activation. A partial response means records were committed with missing credentials. A repeated workflow import returns 409. Check the destination before retrying an interrupted request.

The current service reads legacy AES-256-CBC records and writes authenticated AES-256-GCM records. Older images cannot read the new format. For a rollback restore the matching pre-upgrade database, credential key and application together. Keep the key version with the snapshot inventory and store the key separately. Losing the matching key makes the saved credentials unusable.

1. Drain runs and stop all writers, API replicas, schedule dispatchers and workers. Keep PostgreSQL running. Verify an encrypted snapshot and its matching key in an isolated restore first.
2. Keep the current `CREDENTIAL_ENCRYPTION_KEY` in the protected Compose environment. Supply a new independent 32-byte random key as 64 hex characters in `NEXT_CREDENTIAL_ENCRYPTION_KEY` through the operator's secret store. Keep both versions recoverable. Do not put secret values in command arguments or source control.
3. From the Compose project, run both commands below with the deployment's normal Compose files. Compare the dry-run count with the credential count before applying. Each command takes an exclusive table lock. The apply command verifies each write in a single transaction. A failure before commit rolls back the transaction.
4. After a successful commit, set `CREDENTIAL_ENCRYPTION_KEY` to the new value for every process, remove the temporary variable, recreate services and verify a saved test credential and execution. If the commit outcome is uncertain, keep writers stopped and check which key reads every record using `--check` with an independent temporary target key. Rehearse a restore if neither works. Do not rotate authentication secrets in this operation.

```sh
docker compose run --rm -T --no-deps -e NEXT_CREDENTIAL_ENCRYPTION_KEY nodedrop bun src/scripts/rotate-credentials.ts --check
docker compose run --rm -T --no-deps -e NEXT_CREDENTIAL_ENCRYPTION_KEY nodedrop bun src/scripts/rotate-credentials.ts --apply
```

## Restore and rollback

1. The deployment operator records the running image digest, migration count, service settings and backup timestamp. Pause intake and schedules, drain jobs where possible and record outstanding job and wait IDs before changing anything.
2. Start an isolated pgvector cluster and an empty Redis namespace with outbound deliveries disabled. Create an empty database named with the prefix `nd_restore_` on that cluster. Confirm host and database independently, set `PGDATABASE` to that target and use the key version that created the archive.
3. Run `node ops/database-backup.mjs restore nodedrop-<timestamp>.ndpg` with the actual archive filename. Restore uses one transaction with owner and ACL restoration disabled. Reapply the intended grants. Restore assets and the matching application secrets from their separate stores.
4. Start the matching application image and worker against the restored data. Check `/readyz`, worker heartbeat, journal count, sign-in, membership, credential validation, workflow and execution counts. Run a synthetic chain and inspect every node result. Measure elapsed time through the first correct result against 30 minutes. Compare the last known committed record and backup timestamp to determine loss against 24 hours.
5. Compare outstanding jobs, provider receipts and scheduled waits with durable history. Do not replay ambiguous external writes. Requeue only confirmed unprocessed work with the original deduplication key after checking for existing jobs. Escalate uncertain outcomes for review. Keep production intake paused until reconciliation completes.
6. On an upgrade failure retain the failed database for diagnosis. Restore the pre-upgrade backup to another database with the previous image. Reconcile writes since the snapshot before switching traffic. Keep only one scheduler active. The operator owns the rollback decision and records outcomes in the release log.

## Draining and interrupted writes

Compose allows 50 seconds for the API and dedicated worker to exit. Each process sets a 45-second deadline. During shutdown the API reports HTTP 503 with a short retry interval and stops accepting work. The dedicated worker stops pulling new jobs and waits for active jobs. Allow time for lock expiry and stalled job detection after a forced stop.

For a queued execution already marked running, a redelivery after lock loss can mean that the first worker wrote to an external system before it stopped. The replacement worker marks that run and any running nodes as failed with code OUTCOME_UNKNOWN. Check the provider's records before beginning another run. Both retry endpoints reject this case with HTTP 409. Preserve the run and its timestamps until the operator has reconciled the write. A completed or cancelled run keeps its terminal state. This recovery requires a surviving Redis job and execution context. Direct execution has no durable job to redeliver.

## Alert sampling

Install locked dependencies from the repository root. Set `COMPOSE_PROJECT_NAME`, `COMPOSE_FILE` for the base and worker files, and `PUBLIC_URL` to the API origin. The operator must be able to inspect only the intended Docker host. The monitor assumes the default Compose service names, database `node_drop` and database role `postgres`. Keep Docker access outside the application containers.

Set `ALERT_STATE` to a persistent file path in a private directory, unique per deployment. Set `ALERT_TO` to the demo administrator for pilot tests. Configure `SMTP_HOST`, `SMTP_PORT`, `SMTP_FROM` and both `SMTP_USER` and `SMTP_PASSWORD` if authentication is needed. The monitor requires TLS for external SMTP. Run `node ops/health-monitor.mjs` once per minute. A delivery error returns a failing exit code and leaves the unsent transition eligible for the next run. Monitor scheduler failures separately.

| Signal | Trigger | Recovery |
| --- | --- | --- |
| Readiness | HTTP status other than 200 or no response in 7 seconds | HTTP 200 |
| Workers | Healthy dedicated replicas below `MIN_WORKERS` (default 1) | Minimum healthy count restored |
| Queue | At least `MAX_PENDING` (10) QUEUED records or oldest at least `MAX_PENDING_SECONDS` (60) seconds old | Both measures below threshold |
| Database | Queue query failed or returned invalid data | Valid sample |

The command prints one JSON record per invocation. It includes the API readiness and release, worker identifiers and release, heartbeat age in milliseconds, job counters and SQL queue depth and age. Set VERSION and GIT_SHA at image build time. An absent, malformed or 30-second-old heartbeat does not count toward the minimum healthy worker count. Compare worker IDs with the request and execution IDs in structured application logs. Keep execution IDs out of metric labels.

An unknown queue sample leaves its prior incident open. Each check sends a single opening message and a single resolution on state change. Messages exclude workflow data. The local `--alerts` drill captures mail on loopback with Mailpit, a threshold of two and an optional `ALERT_TO` override. It never uses an external SMTP relay. Real inbox delivery and scheduled host monitoring remain unverified.

## Repeat the drills

Run from the root with a local image, synthetic data and no production environment file. Test scripts create and remove uniquely named Compose projects. The upgrade fixture specifically requires a compatible five-migration image.

```sh
node tests/production-smoke.mjs nodedrop-candidate:local --schema
node tests/production-smoke.mjs nodedrop-candidate:local --isolation
node tests/production-smoke.mjs nodedrop-candidate:local --catalog
node tests/production-smoke.mjs nodedrop-candidate:local --alerts
node tests/production-smoke.mjs nodedrop-candidate:local --interrupt
node tests/production-smoke.mjs nodedrop-candidate:local --pilot
node tests/production-smoke.mjs nodedrop-candidate:local --upgrade-from nodedrop-candidate:pre-retry
```

Repeat the recovery drill on the next release candidate, with a follow-up planned for 16 December 2026. A hosted staging run still needs persistent storage and a provider sandbox.

## Isolated code execution

By default the Code node refuses both JavaScript and Python. Leave it disabled for public Cloud and on shared hosts. Custom package approval is independent of this runner. The socket accepts only fixed language runtimes and JSON input.

For opt-in self-hosting, use an isolated Linux amd64 worker host with a separate unprivileged runner account, a [rootless Docker daemon](https://docs.docker.com/engine/security/rootless/) with cgroup limits enforced, and no application secrets in the runner environment. Use a private Unix socket directory, owned by the runner. Grant only the worker's mapped group traversal and socket access. The socket is created with mode 0660. Mount only that directory read-only into the process executing the Code node. Never share Docker credentials or the daemon socket with NodeDrop.

Preload reviewed images on the runner daemon. Verify their digests as part of your own image intake process. Test under the service account before starting the helper.

```sh
docker pull node:24-bookworm-slim
docker pull python:3.13-alpine
node tests/code-runner.mjs
CODE_RUNNER_SOCKET=/run/nodedrop-code/runner.sock node ops/code-runner.mjs
```

Set `CODE_RUNNER_SOCKET` to the corresponding absolute path inside the executing worker, or the API for direct execution. Restart the affected process. Keep the helper under service supervision. Remove a stale socket only after stopping its owner. To disable execution, unset the variable and restart the executing processes.

One request per helper can run at a time. Busy requests fail. Each disposable container runs as UID 65534 with no external network, no host mounts, a read-only root filesystem, no Linux capabilities, a 32-process limit, 0.5 CPU and 128 MiB of memory. Check that the host enforces these [Docker limits](https://docs.docker.com/reference/cli/docker/container/run/). The deadline is at most 30 seconds. Each JSON request and response is limited to 1 MiB. JavaScript returns a JSON value and Python prints JSON. The service passes only the code and workflow items into the runtime. Treat those items as sensitive.

Run `node tests/production-smoke.mjs nodedrop-candidate:local --isolation` to verify the default refusal and Bun socket protocol separately from the live runtime tests. Test cancellation on the target worker and check that no `nd-code-` containers remain before enabling the feature.

## Dispatch safety

Use one opaque printable ASCII `Idempotency-Key` of 1–200 characters per logical request to POST /api/executions or an authenticated webhook. Retry the same body, including JSON field order, and the same webhook query. REST scope includes the actor, workspace and workflow. Webhook scope includes the workflow, trigger and test mode. A replay returns the original execution ID for REST or a duplicate acknowledgement for webhooks. It never returns cached provider output. Single-node previews and unkeyed calls are independent requests.

A conflicting payload or pending dispatch returns 409. Inspect history before using a new key. Accepted keys survive at least 24 hours and active runs retain them. If a process disappears during acceptance, unresolved receipts require operator reconciliation with the external system. A busy isolated webhook returns 429 with Retry-After before starting work. Only this rejection releases its key for retry. This is separate from the HTTP Request node, which allows up to three backoff retries only for safe GET, HEAD and OPTIONS calls. A server delay exceeding the retry budget stops automatic retry. Manual retry creates one new run per source snapshot. Interrupted or timed-out work with an uncertain external outcome requires verification before a new run.

Use API-only mode and separate workers for tenant admission. The default worker has five slots. EXECUTION_WORKSPACE_CONCURRENCY defaults to four across replicas. Use a value lower than total slots to reserve capacity for other workspaces. The private single-worker staging stack uses two of three. Direct mode bypasses the queue. NODE_TIMEOUT_MS defaults to 30000 and WORKFLOW_TIMEOUT_MS to 300000 per active segment, excluding queue and durable timer waits. HTTP calls receive an abort signal. A timeout cannot undo a write already made, preempt synchronous in-process code, or force a non-cooperative provider to stop.

Schedules use the saved IANA timezone or UTC. Occurrences use BullMQ job identity. The scheduler skips occurrences older than SCHEDULE_GRACE_MS (300000 by default) and does not synthesize every missed tick. The Amsterdam 02:30 tests expect 03:30 during the spring gap and one occurrence during the autumn fold. On recovery, restore the matching database and installation keys first. Let the API re-register pending waits and schedules. Inspect the worker queue before admitting traffic. Missing durable jobs older than the active budget plus one minute are marked uncertain. Never re-submit old provider writes blindly. Redis persistence determines which jobs survive a hard host loss. The staging service uses AOF. Before enabling AOF on a previously RDB-only host, take a snapshot, enable AOF on the running instance, verify conversion, then persist its settings.

## Operations and privacy

GET /api/system/operations is restricted to installation administrators. Outcomes cover 24 hours. Timing counters accumulate per live process, in milliseconds, and reset at restart. Workers publish every five seconds with a 30-second expiry. CPU is cumulative microseconds. Redis counters cover the Redis server. PostgreSQL reports pool acquisition time and active queries over one second without SQL text. Reserve capacity for migrations, backups and emergency connections. With one API and three workers using 20 maximum connections each, budget 80 application connections and reserve at least 20 additional connections. Size DB_POOL_MAX and DB_POOL_MIN for the actual deployment.

Verified users can opt in under Executions when SMTP is configured. GET and PUT /api/executions/notifications/failures use the signed-in member and current workspace. PUT accepts only an enabled boolean. The newest failure of an owned workflow is linked at most once per 15 minutes. Only active verified members receive mail. An unavailable relay leaves an unconfirmed delivery in the admin metrics. A failed delivery is not automatically repeated. Check SMTP and the history before enabling alerts for real users.

Execution data deletion is opt-in. Set EXECUTION_RETENTION_DAYS after approving a retention period. Cleanup runs each minute and processes at most CLEANUP_BATCH (default 100) terminal runs and their dependent history, plus a batch of webhook logs and stale timestamped extraction directories. Active runs and pending waits are excluded. Queue history defaults to QUEUE_KEEP_COMPLETED=100 and QUEUE_KEEP_FAILED=50. Each file log rotates at LOG_FILE_BYTES=10485760 and retains LOG_FILE_COUNT=5.

The release verifier includes operations, mixed traffic, capacity and local provider recovery. Use an isolated machine and a prebuilt image. Run `node tests/production-smoke.mjs IMAGE --upgrade-from PREVIOUS` with the historical five-migration fixture to exercise a schema upgrade and paired rollback. The release operator owns the stop decision. On failed readiness, login, execution, data comparison, or a growing backlog, halt admission, drain workers, preserve failed volumes, restore the matching previous image and snapshot in an isolated database, then check login and a full workflow before resuming.
