# NodeDrop release verification, 17 December 2026

## Local P1 verification on 17 December 2026

[Application 7cfc102](https://github.com/node-drop/nodedrop/commit/7cfc10253134a4aad6d1a11082fcceedbbb74b35) runs at [localhost](http://localhost:5678/workflows) with a separate worker. Both containers use `sha256:f3406d71a75eb5758e1b5919f1d53d767004e8bee866df1f54a576f1e25b7c40`. Both were healthy after the update. The API reported one dedicated worker. PostgreSQL advanced from nine to ten migrations with the existing user and workflow intact. The [follow-up 6ede7c6](https://github.com/node-drop/nodedrop/commit/6ede7c6a7b621dfdff8816cd04b9b6fceb871bda) changes only the test harness. The previous working image `bdb7f1b` remains available locally.

**Deployment boundary** — Local Docker, encrypted local backups and a local provider were selected for this phase. Coolify, public registration, hosted image publication and the production environment were left unchanged. A successful test on this workstation does not establish server capacity. The release operator should run the [recovery procedure](https://github.com/node-drop/nodedrop/blob/7cfc102/ops/README.md) with an approved prebuilt image and an isolated target before admitting hosted traffic.

### Reliability, monitoring and recovery

| Checks | Evidence |
| --- | --- |
| F1, F2 | Concurrent identical API requests produced one accepted run. A changed payload returned 409. Another workspace could reuse the same key. A webhook replay returned a duplicate acknowledgement. The crash drill observed one external write before worker loss and denied a blind retry. HTTP tests covered 401, 429, 503, Retry-After seconds and dates, backoff cancellation, a four-attempt ceiling and one attempt for writes. Keyed acceptance is separate from provider-side guarantees. |
| F4 | Two replicas shared a two-run tenant limit. Six slow requests from one workspace left room for another workspace to complete while the first still had queued work. The workflow deadline stopped the slow chain, recorded an uncertain outcome and blocked manual retry. Production queue defaults are four per workspace and five per worker. Direct execution bypasses the worker limit. |
| F5 | A queued job survived a saved Redis restart and API restart with exactly one successful node. Dedicated, embedded and direct timer checks verified one continuation, cancellation and permission revocation. A synthetic orphan was closed with OUTCOME_UNKNOWN. Cron tests verified the five-minute grace window, skipped late jobs and the Amsterdam spring gap and autumn fold. The restart test used a persisted Redis snapshot. A hard host loss can still lose unsaved jobs. |
| F7 | Automatic deletion of execution history requires an explicit retention period. Two-row cleanup batches removed expired runs while retaining a pending wait. A stale extraction folder was removed and a recent one survived. The repeated retention experiment is described below. |
| G5 | Windows Task Scheduler ran NodeDrop-local-backup at 20:15 with exit code 0. The task runs at 08:15 and 20:15 Europe/Amsterdam with catch-up, keeping 14 authenticated AES-GCM snapshots including the database, custom node files and matching configuration. The directory ACL is restricted to the account and SYSTEM. The key is protected by user-scoped Windows DPAPI. The same Windows profile and Docker Desktop must be available. The local runbook at `%LOCALAPPDATA%/NodeDrop/readiness/README.md` covers key access and rollback. Disk or profile loss remains a risk. |
| G6 | The upgraded local database restored into a separate container with no network in 4.688 s. User, workflow, execution and migration counts matched. The independent pilot restored all 34 pre-snapshot runs, with a snapshot age of 18.914 s. Session access, execution and authentication with the recovered credential at the isolated provider completed in 26.783 s. The pilot recorded 103 distinct executions overall. The installed task also passed its manual run at 20:16 with a 27.205 s provider recovery. The next scheduled drill is 14 January 2027 at 10:00, then every four weeks. |
| H2, H3 | A non-admin received 403. The admin snapshot included queue depth, oldest pending work, worker count, API, worker and provider timing, 24-hour outcomes, retries, pool acquisition, Redis bytes, CPU, RSS, disk and slow-query counts. No test execution ID appeared in labels. The 1.8 s fixture measured at least 1.7 s of provider time. Four processes at DB_POOL_MAX=20 need up to 80 connections plus an allowance for maintenance. No increase to the default cap was made. |
| H5 | Mailpit received a link to the affected execution only for the opted-in, verified owner. The drill checked unverified accounts, other workspaces, preference changes, a second failure during cooldown and an unavailable relay. SMTP failure surfaced as an unconfirmed delivery. Local SMTP is disabled outside the disposable fixture. External delivery remains untested. |
| I1, I4 | Local verification passed 1,202 frontend tests, 242 backend tests and 32 node tests. An injected failure blocked the release verifier and a changed digest invalidated it. The CLI and GitHub website both rejected draft PR creation because the authenticated account lacks collaborator permission. SSH permitted the branch push. No merge or registry push was performed. |
| I3 | Chromium registered and signed in synthetic accounts, created a credential, saved and reloaded a workflow, imported a JSON template and activated its webhook. It also checked cancellation, retry, history, responsive layout and deletion. The Cloud browser test switched between two workspaces through the central handoff on isolated HTTPS origins. |
| I6 | Private staging required a prebuilt image, no published ports and an internal network. A separate disposable upgrade ran from the five-migration fixture through migration 0009 and exercised partial migration repair, credential rotation and preserved data. Rollback restored the earlier image and matching database, verified fresh login and executed a workflow in 27.926 s. The shared Coolify host was excluded. |

### Storage retention

The [retention harness](https://github.com/node-drop/nodedrop/blob/6ede7c6/tests/retention.mjs) used a fresh database and an 8 KiB payload. Thirty batches of ten executions were aged past the 30-day cutoff. Four records were eligible per 600 ms cleanup sweep. Every batch drained with zero residual execution or node rows. Queue history remained capped at 12. The combined PostgreSQL execution and node table footprint peaked at 507,904 bytes and ended at 385,024. The API log directory rotated and peaked at 376 KiB. Redis reached 114 keys and fell to 24 after the socket buffers expired. No execution state or socket buffer keys remained. This is an accelerated retention experiment with short TTLs. The running local application keeps history deletion disabled.

### Hosted checks

The [application](https://github.com/node-drop/nodedrop/actions/runs/50133710499) and [sampling update](https://github.com/node-drop/nodedrop/actions/runs/50135714564) passed all eight jobs each, including Docker integration. GitHub tested image `sha256:781cc685be11093e7b17b38df939276a89c371e2cf71995ce8fa3b12e77fc8a4` for 7cfc102 and `sha256:ddb75d3f1521008658d7be24709e56a08d56e710460555dfabb87fb6cb510f14` for 6ede7c6. These are CI image IDs. No public image was released. Lint reported 2,836 warnings and zero errors across five packages. GitHub also flagged deprecated Node 20 action runtimes in checkout and setup-node.

### Capacity and profiling

The release target was p95 acceptance below 1,000 ms, no missing or duplicate results, recovery within 30 minutes and a recovery point within 24 hours. An AMD Ryzen 9 5900X with 24 logical CPUs ran Docker Desktop Linux amd64 containers, Bun 1.3.14, PostgreSQL 15 and Redis 7. Each execution worker had five slots. Only the throughput matrix lifted the workspace cap to ten. The mixed test used the default cap of four. The intervals are short and the high percentiles have few samples. These measurements do not size the shared host.

**I5 and I5c** — One warmup per graph and mode preceded three batches at each concurrency. Each row shows the combined samples. The 408 workflows produced 1,530 verified node records. Worst acceptance p95 was 142 ms. No incorrect outputs, lost jobs or duplicate results were observed. Ten is the highest concurrency tested. The graphs were a short chain, a 64 KiB transform, three independent 100 ms calls followed by a join and three dependent calls. Acceptance and completion are client observations. Completion includes polling at 100 ms intervals. Queue and provider columns are means in milliseconds per admitted job or provider attempt. A zero indicates no such stage.

| Mode | Graph | Concurrent | N | Runs/s | Accept p50 / p95 / p99 ms | Complete p50 / p95 / p99 ms | Queue ms | Provider ms | Errors | Retries |
| --- | --- | ---: | ---: | ---: | --- | --- | ---: | ---: | ---: | ---: |
| 1 worker | short | 1 | 3 | 6.8 | 24 / 27 / 27 | 150 / 153 / 153 | 2 | 0 | 0 | 0 |
| 1 worker | short | 10 | 30 | 24.57 | 76 / 134 / 135 | 255 / 481 / 483 | 55.267 | 0 | 0 | 0 |
| 1 worker | large | 1 | 3 | 6.36 | 31 / 35 / 35 | 160 / 161 / 161 | 3 | 0 | 0 | 0 |
| 1 worker | large | 10 | 30 | 26.24 | 74 / 142 / 144 | 271 / 497 / 506 | 44.633 | 0 | 0 | 0 |
| 1 worker | join | 1 | 3 | 1.93 | 18 / 18 / 18 | 513 / 528 / 528 | 1.667 | 102.047 | 0 | 0 |
| 1 worker | join | 10 | 30 | 8.03 | 62 / 71 / 71 | 753 / 1352 / 1352 | 271.367 | 102.45 | 0 | 0 |
| 1 worker | serial | 1 | 3 | 1.98 | 18 / 18 / 18 | 499 / 520 / 520 | 1.667 | 102.427 | 0 | 0 |
| 1 worker | serial | 10 | 30 | 8.65 | 52 / 61 / 63 | 711 / 1226 / 1226 | 250.767 | 101.608 | 0 | 0 |
| 3 workers | short | 1 | 3 | 7.8 | 14 / 15 / 15 | 128 / 132 / 132 | 3.333 | 0 | 0 | 0 |
| 3 workers | short | 10 | 30 | 44.86 | 54 / 66 / 80 | 213 / 228 / 238 | 3.333 | 0 | 0 | 0 |
| 3 workers | large | 1 | 3 | 6.73 | 26 / 32 / 32 | 149 / 150 / 150 | 3.667 | 0 | 0 | 0 |
| 3 workers | large | 10 | 30 | 40.2 | 61 / 81 / 82 | 230 / 267 / 268 | 3.8 | 0 | 0 | 0 |
| 3 workers | join | 1 | 3 | 1.98 | 16 / 25 / 25 | 509 / 511 / 511 | 3.333 | 103.088 | 0 | 0 |
| 3 workers | join | 10 | 30 | 14.51 | 48 / 74 / 76 | 679 / 706 / 706 | 2.033 | 101.745 | 0 | 0 |
| 3 workers | serial | 1 | 3 | 2.02 | 10 / 19 / 19 | 499 / 500 / 500 | 2 | 101.677 | 0 | 0 |
| 3 workers | serial | 10 | 30 | 15.33 | 66 / 69 / 79 | 644 / 672 / 673 | 2.067 | 101.135 | 0 | 0 |
| Direct | short | 1 | 3 | 7.36 | 17 / 18 / 18 | 138 / 140 / 140 | 0 | 0 | 0 | 0 |
| Direct | short | 10 | 30 | 42.35 | 66 / 105 / 106 | 216 / 238 / 238 | 0 | 0 | 0 | 0 |
| Direct | large | 1 | 3 | 7.18 | 18 / 18 / 18 | 138 / 144 / 144 | 0 | 0 | 0 | 0 |
| Direct | large | 10 | 30 | 39.83 | 66 / 79 / 85 | 233 / 270 / 271 | 0 | 0 | 0 | 0 |
| Direct | join | 1 | 3 | 1.97 | 17 / 21 / 21 | 509 / 513 / 513 | 0 | 103.284 | 0 | 0 |
| Direct | join | 10 | 30 | 12.99 | 49 / 73 / 76 | 668 / 836 / 838 | 0 | 102.412 | 0 | 0 |
| Direct | serial | 1 | 3 | 2.01 | 16 / 18 / 18 | 511 / 513 / 513 | 0 | 102.996 | 0 | 0 |
| Direct | serial | 10 | 30 | 12.67 | 45 / 62 / 65 | 699 / 811 / 820 | 0 | 102.276 | 0 | 0 |

The mixed run sent 15 waves of ten, including 105 short, large or delayed API workflows, 15 scheduler occurrences through BullMQ and 30 live webhook calls. The isolated trigger rejected overlapping attempts before dispatch. All 15 such responses carried a one-second retry instruction. Reusing the keys produced the intended 150 workflows exactly once, with a drained queue. Rate was 5.33 runs/s across 28.15 s. API acceptance was 48 / 104 / 116 ms and completion was 446 / 940 / 1,136 ms. Webhook handler time peaked at 498 ms including the final result.

**I5d** — CPU is aggregate process time over the measurement interval including the short metrics settle period. Peak RSS is a sum of process lifetime high-water marks sampled at stage end, so it can exceed simultaneous usage. Redis traffic includes all network bytes for the isolated server. PostgreSQL acquisition and worker-stage columns give means per measured operation. The direct path does not use worker state, persistence or publish instrumentation. A preliminary direct-mode sample included a stopped API heartbeat. This table uses the corrected sampler, which verifies that the same processes contributed at both ends of each interval and rejects declining counters.

| Mode | Graph | Concurrent | CPU ms | Peak RSS MiB | Pool ms | Redis bytes | State ms | Persist ms | Publish ms |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 worker | short | 1 | 777 | 650 | 0.031 | 95197 | 1.198 | 5.043 | 0.498 |
| 1 worker | short | 10 | 2727 | 675 | 0.394 | 769279 | 1.764 | 5.592 | 0.876 |
| 1 worker | large | 1 | 727 | 675 | 0.019 | 3235969 | 0.643 | 5.74 | 0.623 |
| 1 worker | large | 10 | 2951 | 728 | 0.053 | 32218892 | 2.259 | 6.502 | 1.09 |
| 1 worker | join | 1 | 1360 | 728 | 0.011 | 161145 | 0.451 | 3.016 | 0.268 |
| 1 worker | join | 10 | 7392 | 746 | 0.024 | 1238129 | 1.117 | 5.62 | 0.939 |
| 1 worker | serial | 1 | 1486 | 746 | 0.012 | 148823 | 0.492 | 3.619 | 0.339 |
| 1 worker | serial | 10 | 5976 | 746 | 0.021 | 1013786 | 1.362 | 4.754 | 0.861 |
| 3 workers | short | 1 | 863 | 1306 | 0.022 | 218451 | 0.653 | 3.155 | 1.417 |
| 3 workers | short | 10 | 2606 | 1307 | 0.128 | 800082 | 1.366 | 5.913 | 1.126 |
| 3 workers | large | 1 | 1111 | 1307 | 0.018 | 3293838 | 0.683 | 5.094 | 0.521 |
| 3 workers | large | 10 | 3034 | 1322 | 0.066 | 32260564 | 2.433 | 6.307 | 1.44 |
| 3 workers | join | 1 | 1843 | 1324 | 0.014 | 221442 | 0.432 | 3.808 | 0.305 |
| 3 workers | join | 10 | 6393 | 1339 | 0.023 | 1315509 | 1.016 | 5.318 | 0.697 |
| 3 workers | serial | 1 | 1591 | 1355 | 0.011 | 140286 | 0.424 | 3.172 | 0.285 |
| 3 workers | serial | 10 | 5230 | 1376 | 0.022 | 1015021 | 0.798 | 4.516 | 0.422 |
| Direct | short | 1 | 341 | 324 | 0.032 | 28146 | — | — | — |
| Direct | short | 10 | 1286 | 369 | 0.985 | 132657 | — | — | — |
| Direct | large | 1 | 343 | 369 | 0.023 | 417069 | — | — | — |
| Direct | large | 10 | 1302 | 393 | 0.018 | 4068090 | — | — | — |
| Direct | join | 1 | 1034 | 393 | 0.015 | 37867 | — | — | — |
| Direct | join | 10 | 3218 | 393 | 0.01 | 261971 | — | — | — |
| Direct | serial | 1 | 884 | 393 | 0.014 | 78933 | — | — | — |
| Direct | serial | 10 | 3086 | 393 | 0.01 | 168927 | — | — | — |

**Before and after at ten concurrent runs**

| Mode | Graph | bdb7f1b runs/s | 7cfc102 runs/s |
| --- | --- | ---: | ---: |
| 1 worker | short | 33.32 | 24.57 |
| 1 worker | large | 25.05 | 26.24 |
| 1 worker | join | 8.53 | 8.03 |
| 1 worker | serial | 8.88 | 8.65 |
| 3 workers | short | 48.03 | 44.86 |
| 3 workers | large | 34.93 | 40.2 |
| 3 workers | join | 15.53 | 14.51 |
| 3 workers | serial | 15.82 | 15.33 |
| Direct | short | 39.16 | 42.35 |
| Direct | large | 43.14 | 39.83 |
| Direct | join | 13.42 | 12.99 |
| Direct | serial | 13.89 | 12.67 |

A single-definition lookup now retains trigger inference and workspace-scoped package resolution. A separate experiment replaced per-node Redis graph rewrites with a small progress hash. The one-worker large stage at concurrency ten transferred 56,226,732 bytes before the progress change and 32,218,892 afterward. The initial comparison covered only that one-worker portion because a Compose change recreated the API during scale-up. The harness now scales the worker alone. Throughput changes vary by workload. There is no evidence for a blanket speedup. Database and publish costs were measured separately. No event fields were removed. The three provider waits still run sequentially inside a single workflow, including the independent branches. The pilot meets the acceptance goal without changing the execution runtime. For rollback restore the matching image and database, keep the default four-per-workspace limit with one five-slot worker and verify the backlog drains before increasing capacity.

## Critical readiness checks on 17 December 2026

[Candidate bdb7f1b](https://github.com/node-drop/nodedrop/commit/bdb7f1b093efc0dbfcf7ab014efb86dfeb70ffbf) is on `codex/cloud-readiness`. The [hosted checks](https://github.com/node-drop/nodedrop/actions/runs/50117211492) passed all eight jobs. The test suites passed 1,202 frontend tests, 232 backend tests and 32 node tests. Lint reported 2,836 warnings and zero errors. The hosted workflow verified image `sha256:187c3a099aaaaf50120f563ea9dac908a01111580cda32dbfa4ad1b81be7c859`. Local tests used Docker Desktop, Linux amd64 containers, Compose 2.40.3 and disposable PostgreSQL 15, Redis 7 and Mailpit services. No customer data or live provider account was used.

| Checks | What changed and how it was verified |
| --- | --- |
| A4, D2 | The engine, services, factory, HTTP handlers, triggers and sockets now agree on execution IDs and failure handling. A missing trigger returned 422 over REST and a negative socket acknowledgement. A rejected enqueue left no provisional SQL record, Redis state or job. Direct execution returns a failed node result with the original ID once execution has begun. |
| C1, C2 | Service queries enforce ownership and current workspace membership. The two-workspace tests covered credentials and shares, variables, workflows, team assignments, environments, backup import, nested workflows, execution history, preview results, failed jobs, controls, subscriptions and queued work after a role change. Revoking membership disconnected a subscribed client on a second API. Multiple APIs need the Redis socket adapter enabled. |
| C5 | Production debug routes returned 404. The suite exercised secure sessions, invalid origins, closed registration, reset expiry, reuse, login, logout and revocation. A second process completed an OAuth callback using encrypted Redis state. Two simultaneous attempts produced one exchange. A local provider stub supplied tokens and the HTTP result exposed only credential metadata. Live provider approval and recovery remain separate checks. |
| C7 | Production logs permit only known message labels and structured operational fields. Synthetic webhook and provider markers stayed out of diagnostics on success and failure. Reset links were checked against app logs. Production client builds drop console calls and source maps. |
| C8 | The Code node requires an explicitly configured private socket. JavaScript and Python ran in unprivileged disposable containers with no application secrets, external networking or writable root filesystem. Inside the sandbox, cgroup v2 reported 128 MiB of memory, a 0.5 CPU quota and 32 processes. The open-file limit was 64. Runtime checks covered the output limit, deadline and cancellation. The TypeScript client completed both language requests through a private local pipe and aborted an infinite loop with zero leftover runner containers. The Linux app container separately exercised the actual Code node over a Unix socket with a test responder. Custom package isolation and unapproved version rejection passed. Keep the optional helper disabled on the shared host. |
| C9 | Migration 0008 adds a workspace audit journal. Tests covered owner access, member and unrelated workspace denial, role changes, credential access, workflow and execution actions, backup export and import, marker exclusion and physical deletion of a 91-day-old event. An additional disposable admin test verified account suspension, reactivation and session revocation with actor and target IDs and no email address in the events. Only the most recent 100 records within 90 days are visible. HTTP mutation events use a post-response hook. Monitor write failures since a failed audit insert cannot undo a completed request. |
| D6 | Late events cannot reopen finished editor runs. Private previews poll until the worker reports a terminal result, without adding entries to persistent history. Chromium verified recovery, cancellation, retry, deletion rollback and reload. |
| E8 | Hybrid and dedicated worker checks passed. The published Compose file and generated installer both booted with 59 nodes, the queue available and the embedded worker running. The compatibility check used `ghcr.io/node-drop/nodedrop@sha256:cec7a2c335c9f884829607409bf9d44ec5b239fad243d5d2abfe06a4329db4cf`, revision `cdef3c8`. The new candidate is a separate build. See the [deployment instructions](https://github.com/node-drop/nodedrop/blob/bdb7f1b093efc0dbfcf7ab014efb86dfeb70ffbf/DOCKER.md). |

### Pilot and rollback on bdb7f1b

The final build used local image `sha256:91e2f059b960d89052ce4af0ba5417a382acbe0744226cb00746adb2f51470c7`. All 102 execution IDs were distinct and accounted for across warmups, single-run baselines and three sets of 30 runs at concurrency ten. Times are milliseconds at p50, p95 and p99.

| Mode | Workflows/s | Acceptance | Completion | First node |
| --- | ---: | --- | --- | --- |
| One dedicated worker | 28.97 | 72 / 130 / 131 | 284 / 382 / 423 | 64 / 192 / 193 |
| Three dedicated workers | 32.61 | 72 / 137 / 137 | 220 / 412 / 422 | 41 / 124 / 134 |
| Direct | 40.54 | 74 / 118 / 119 | 203 / 345 / 346 | 18 / 25 / 27 |

The pilot restore to fresh PostgreSQL and Redis retained 34 of 34 executions and completed login, credential validation and a workflow in 26.390 seconds. The snapshot was 18.906 seconds old. These short synthetic runs do not establish live backup freshness, sustained capacity or recovery with a third-party integration.

A separate local upgrade from the five-migration baseline verified migration through 0008 and replay, interrupted upgrade repair, permission preservation, wait and schedule preservation, mixed credential rotation, rollback on a corrupt row and rejection of the old key. Restoring the previous image and matching encrypted backup took 26.230 seconds through a fresh login and successful execution. No disposable test containers or volumes remained after the drills.

To reproduce the local checks, use the exact checkout, Node 22 or later, Bun 1.3.14 and Docker Compose. Install the dependencies described in the [hosted workflow](https://github.com/node-drop/nodedrop/blob/bdb7f1b093efc0dbfcf7ab014efb86dfeb70ffbf/.github/workflows/checks.yml). The upgrade drill also needs the five-migration baseline `nodedrop-candidate:pre-retry` identified below. Preload the language images specified in the [runner setup](https://github.com/node-drop/nodedrop/blob/bdb7f1b093efc0dbfcf7ab014efb86dfeb70ffbf/ops/README.md#isolated-code-execution).

```sh
docker build --build-arg GIT_SHA=bdb7f1b093efc0dbfcf7ab014efb86dfeb70ffbf -t nodedrop-candidate:local .
node tests/verify-candidate.mjs
node tests/code-runner.mjs
node tests/production-smoke.mjs nodedrop-candidate:local --pilot
node tests/production-smoke.mjs nodedrop-candidate:local --upgrade-from nodedrop-candidate:pre-retry
```

### Deployment boundary

The public marketing site and the demo, demo API and Cloud health checks returned HTTP 200 on 17 December. Both demo endpoints still reported `ddf8c3e`. Cloud health did not include a revision. The staging branch is separate from the local template checkout. No merge, image publication, Coolify rebuild, live migration, external email or change to registration was made during this pass. Keep the shared host on a single build at a time. Use a prebuilt image for the hosted deployment and rollback rehearsal in I6. Complete the provider recovery drill in G6 before public signup.

## Vega update and staging incident on 16 December 2026

[Candidate 5bf3475](https://github.com/node-drop/nodedrop/commit/5bf347511adbc3dc533de29ec615672289a5e336) is on `codex/cloud-readiness`. The update uses shadcn 4.24.1, Base UI 1.9.0, the base-vega preset and Tailwind 4.3.5. The repository's frozen Bun install passed and the audit reported zero advisories. This does not guarantee every dependency is free of defects. The frontend passed 1,194 tests. Desktop and mobile execution history now have browser coverage at 1,280 and 375 pixels. The first integration run caught missing Better Auth fields. Migration 0007 and rolled-back signup cookie handling passed [all eight checks at c009c34](https://github.com/node-drop/nodedrop/actions/runs/49676737633). [Latest candidate checks](https://github.com/node-drop/nodedrop/actions/runs/49679957335) passed all eight jobs, including the private staging check and the desktop and mobile execution history checks.

### Local results for 5bf3475

Using Docker Desktop on an AMD Ryzen 9 5900X (24 logical cores), the exact build `sha256:b996274b0b01cecda79d2f371d5950c6b0fc019217e8354cd769a4a31ebf0364` passed the private Compose and Chromium drills. Chromium verified sign-in, save, reload, cancellation, retry, recovered execution, delete rollback and refresh. The Bun workspace audit and the browser package's npm audit each reported zero advisories.

With a maximum of 10 concurrent runs, the pilot completed 102 distinct executions including warmups, single-run baselines and batches of ten. No execution records were missing or duplicated. Each row below summarizes 30 runs at concurrency ten. Times are in milliseconds at p50, p95 and p99.

| Mode | Workflows/s | Acceptance | Completion | First node |
| --- | ---: | --- | --- | --- |
| One dedicated worker | 15.25 | 134 / 175 / 191 | 536 / 739 / 740 | 127 / 379 / 404 |
| Three dedicated workers | 20.51 | 139 / 174 / 183 | 393 / 600 / 613 | 80 / 121 / 166 |
| Direct | 33.66 | 73 / 143 / 150 | 269 / 331 / 331 | 14 / 26 / 27 |

The local restore retained all 34 pre-restore records in a fresh database. At the database check the snapshot was 18.469 seconds old. Recovery through session, saved test credential validation and a successful workflow took 25.446 seconds. This meets the 30-minute recovery target in the drill. The age of a freshly taken test snapshot cannot establish a 24-hour recovery point for production. A provider sandbox, current live backup age and sustained load remain unverified.

Reproduce from the staging checkout with Docker Desktop, Node and Chromium installed.

```powershell
docker build --build-arg GIT_SHA=$(git rev-parse HEAD) -t nodedrop-candidate:local .
node tests/staging-smoke.mjs nodedrop-candidate:local
node tests/production-smoke.mjs nodedrop-candidate:local --pilot
node tests/production-smoke.mjs nodedrop-candidate:local --browser
```

### Shared host incident

- At 00:46 CET I started a private Docker Compose build in the new `nodedrop-demo2 / staging` environment on the shared Coolify host. I did not first check available memory or reserve capacity for compilation. Runtime container limits did not constrain the build. Coolify recorded exactly two overlapping deployments on the same 2-vCPU, 8 GB server. The first started at 00:45:19 and staging started at 00:46:54. The host allowed two concurrent builds. The 00:40 system sample before both jobs showed 2.62 GiB available RAM and 90.92% swap used. At 00:50 it showed 1.39 GiB available, 99.99% swap used and a one-minute load of 16.52. The last staging build log was TypeScript and Vite compilation. The server became unresponsive around 00:53. SSH showed 191 MiB available RAM, full 2 GiB swap and a one-minute load average of 183. The demo, Cloud and Coolify checks timed out. The system journal recorded repeated memory-pressure warnings before the reboot. There was no recorded kernel out-of-memory kill. Both deployments failed. Overlap likely contributed but the per-build memory peaks and exact cause remain unknown.
- Attempts to cancel just the staging build through SSH timed out. A new host boot began at 00:59:31 CET. I did not initiate it and the cause is unconfirmed. Coolify reported the staging job failed. No staging containers remained. The public endpoints initially returned 503. By 01:02 CET both demo health endpoints and Cloud returned HTTP 200 with healthy queues and 59 registered nodes. The demo still runs `ddf8c3e` with its embedded worker, an existing admin and signup disabled. Cloud still runs image `e00f6f6` with a separate healthy API and worker. Browser checks reached the demo sign-in form and authenticated Cloud workspace. These checks do not prove uninterrupted execution or zero data loss.
- I set only the new staging application to manual deployments and verified no build started after pushing `5bf3475`. The updated staging Compose file has no build directives, requires a locally loaded image through STAGING_IMAGE and disables image pulls for the API and worker. Local verification uses a randomly named project and isolated volumes. The candidate gate checks both the private network and the absence of public ports.
- At 01:15 CET, with approval, I reduced the Coolify server limit from two concurrent builds to one across all projects on this host. I verified the persisted setting and the unchanged queue limit of 25. Demo and Cloud health checks returned HTTP 200 without restarting the applications. This prevents simultaneous Coolify builds on this host. A single build can still exceed available memory.
- Leave the failed deployment stopped. Do not retry the old build. Before a new hosted drill, use a separate staging host or confirm available runtime capacity and load a verified, commit-tagged image built elsewhere. Confirm the current Compose revision, image ID, backup age and rollback owner. Check API and worker health, login and one synthetic execution before an upgrade and again after rollback. A successful hosted rollback is still outstanding.

## Cloud integration on 16 December 2026

Published merge [`0366f1a`](https://github.com/node-drop/nodedrop/commit/0366f1a4adaf781a558d103041385797b6afb7ea) on `codex/cloud-readiness` contains both the hosted staging revision `282fb66` and Cloud revision `e00f6f6`. The two source branches are unchanged. The combined revision passed local and hosted verification. Its code and migrations have not been deployed to Coolify.

- Cloud keeps `0005_workspace_billing`. The combined journal applies the idempotent retry column and index at `0006_execution_retry`. The schema drill verified upgrades from each conflicting 0005 history, missing-migration detection, preserved billing and retry rows, rejection of duplicate retries, and replay.
- The merged Docker image passed isolated Cloud signup, local Mailroom, simulated Stripe billing, concurrent retry accounting and rejected enqueue quota recovery. Its API reported one, zero and then one dedicated worker through a stop and restart. Workspace isolation, role restrictions and active socket revocation passed in a separate disposable project.
- Upgrading from a five-migration fixture, repairing a partial migration, rotating credentials and restoring the previous image with its backup passed. A fresh login and a successful workflow completed in 25.565 seconds from the start of rollback.
- Frozen install, shared builds, Docker build, both type checks and lint passed locally. The frontend passed 1,191 tests, backend 230, nodes 32, Cloud domain and billing configuration 6, and operations and release gates 8. Lint still reported 2,878 warnings. The local Docker image ID was `sha256:072aad5b161ef14d827395289d234b067ae203344d04ab328e47f06f4c4292d2`.
- [GitHub Actions](https://github.com/node-drop/nodedrop/actions/runs/49672179987) passed all eight jobs. The verified image was `sha256:72bd2d2cc4a2e8660491f7203cdf455c8d28bf134d981c61180bfc7e86cf8c98`. Both 0005 upgrade paths, Cloud billing and session tests, dedicated worker recovery, Mailpit and the Chromium workflow passed. Coolify staging and hosted rollback remain open.

## Which Coolify project serves which site?

| Address | Resource checked | Outcome |
| --- | --- | --- |
| [nodedrop.app](https://nodedrop.app) | Marketing site. Coolify's `nodedrop.app` project uses the separate naumanahmed19/nodedrop.app repository. | Redirected to www and returned 200. No change. |
| [demo.nodedrop.app](https://demo.nodedrop.app/login) and [demoapi.nodedrop.app](https://demoapi.nodedrop.app/health) | `nodedrop-demo2` → `production` → `node-drop/nodedrop:main` | Restored the missing application service. The old resource name still says main. The initial recovery used `codex/demo-recovery`, commit `0a08493`. On 15 December at 18:15 CET both demo endpoints reported `1.0.9-alpha` at [f085bd4](https://github.com/node-drop/nodedrop/commit/f085bd42ed8720653c54006946a96ec3b6ab027a), matching the remote head of `codex/demo-external-nodes`. Both were healthy with 59 registered nodes and an embedded worker. The setup endpoint confirmed an administrator and disabled registration. This deployment is separate from the local readiness work. |
| Playground, documentation, GHCR and older node-drop resources | Separate resources without the demo domains | Left unchanged. |

At 20:45 CET on 15 December, both public health endpoints returned `ok` for `1.0.9-alpha` at [ddf8c3e](https://github.com/node-drop/nodedrop/commit/ddf8c3ec39dfae624ac0720d3f2f3bd1c6175016). This matches the separate demo checkout. The embedded worker was running, the queue was empty and setup confirmed an administrator with registration disabled. The local worker changes have not been deployed.

The initial dashboard said Running when only PostgreSQL and Redis existed. Both demo hosts returned 503. The database had no public tables. Coolify built the [recovery revision](https://github.com/node-drop/nodedrop/commit/0a08493040bc0504e102e9a8bea6bbcac43b3bb4) from the public main baseline `4a14dbe`. The branch excludes local template work. Submodule checkout is off because the optional custom-node Git link has no usable configuration. The deployment log reported Finished. The browser displayed the closed-registration login page. At initial recovery both demo health endpoints returned 200, 24 registered nodes, queue ok and an embedded worker running. The session endpoint responded 200 without an authenticated session.

A private administrator and workspace were provisioned. On 15 December both health endpoints and the login page returned 200. Setup reported an administrator present and public registration disabled. In this deployment authenticated APIs are gated, custom-node installation, in-process code and legacy backup endpoints are disabled. The demo has no dedicated worker. Do not select the old main build for rollback. Keep the known working image and its matching database together. Switching to the development schema requires a tested pgvector upgrade and a restore plan.

## Hosted staging checks

A clean checkout of `origin/main` at `cdef3c8` was used for [codex/readiness-staging](https://github.com/node-drop/nodedrop/tree/codex/readiness-staging). The branch excludes the local template pages and sample workflows. The local checklist and this record stay outside the public branch. The closed demo still reported `ddf8c3e` with 59 nodes, a healthy queue, embedded worker and disabled registration on both domains at 21:44 CET.

- [First hosted run](https://github.com/node-drop/nodedrop/actions/runs/49643019957) at `fbd1ade` passed the seven matrix jobs. The integration job stopped at the password recovery drill with HTTP 429. The synthetic clients shared a source IP. [Second run](https://github.com/node-drop/nodedrop/actions/runs/49644235692) at `c28da2b` allows one bounded retry after Better Auth's cooldown in the test. The production throttles stay enabled. All eight jobs in that run passed. The deliberately injected worker failure stopped the verifier before it could return an image ID.
- Clean local installation with the frozen lockfile, shared builds, frontend build, both type checks and lint passed. Tests passed for the frontend (1,183), backend (230) and nodes (32). No lint errors. The test recipient used an isolated Mailpit service.
- Docker isolation covered environment deployment, rollback, viewer restrictions, membership removal, credential scope and log deletion across workspaces. Trigger tests covered the worker's webhook response, stored metadata and secret markers, socket completion, queued preview, polling and scheduling. The scheduled job was injected after verifying a real Redis scheduler. Waiting for wall-clock dispatch across a daylight-saving transition is still open.
- [Local image built from fbd1ade](https://github.com/node-drop/nodedrop/commit/fbd1ade677f5910f04864f17ac42b2023c35135f) passed the upgrade from the synthetic five-migration fixture, partial migration repair, credential rotation and matching-image rollback. Fresh login and a new workflow completed within 17.82 s of starting rollback. This did not use production data.
- The first local pilot recorded 102 unique executions. At concurrency 10, acceptance p95 was 120 ms with one worker, 170 ms with three and 167 ms in direct mode. The snapshot retained all 34 runs. Login, credential validation and a workflow completed in 66.09 s, but the API had exceeded its 45 s drain deadline and exited with code 1. The original pilot did not check this exit code. This run does not demonstrate a clean shutdown.

- [Revised staging run](https://github.com/node-drop/nodedrop/actions/runs/49645261325) at `282fb66` passed all eight jobs, including the 14 Docker scenarios on a single image. The hosted runner verified image ID `sha256:16454429b1b3cff67063fd4ffc0968a0a3bf95ca3bdaacff3403e7aabdb78e8c`. The [integration log](https://github.com/node-drop/nodedrop/actions/runs/49645261325/job/152902821365) confirms clean stops, crash recovery, scheduler removal after resave, email recovery and the browser tests. No registry publish, merge or deployment occurred. At 22:07 CET the demo remained healthy at `ddf8c3e`.
- Local image built with this Git revision has image ID `sha256:86b142cde068c6bea0451bd9c475121a2d0692eac85e2f058db2c919f484ce3b`. This is a Docker image ID on the Windows development host, not a published registry digest.
- The API timeout reproduced on SIGTERM after bursts of health requests. Both scheduling consumers were still inside BullMQ worker close. Pausing fetches, allowing the processing loop to finish and then closing connections passed all 12 local stop/restart cycles. Each cycle used four batches of 10 health requests. The interruption drill verified clean worker drain, crash recovery without repeating a provider write and direct API drain. The pilot and interruption scripts now require clean container exits during planned stops.
- Repeating the 102-run pilot on the corrected source (`drain3`) retained all 34 pre-restore records. The API and worker exited with code 0. The isolated database was restored in 17.28 s and the snapshot was 17.73 s old. The session, credential check and next successful execution completed in 24.76 s. Acceptance p95 at concurrency 10 was 177 ms with one worker, 163 ms with three workers and 261 ms in direct mode. The runs used 30 samples per mode at concurrency 10 on the local Ryzen 9 5900X. The small pilot does not establish a sustained production throughput limit.
- Removing the schedule disabled the saved trigger and node. Reopening and saving the graph did not recreate the Redis schedule. Mailpit received three simulated alerts and three resolutions for the pilot recipient without duplicates. Live external delivery and live backup scheduling remain open.

### Staging drills on the local Docker host

Use the local working copy's `tests/production-smoke.mjs` and `tests/staging-drills.mjs` with the image built at `282fb66`. The extra flags are local and do not run in the hosted CI matrix.

- `--browser --reconnect` signed in, created and reloaded a workflow, cancelled a queued run and retried its snapshot. Chromium went offline until a history poll failed. After reconnect, the test held a real queued response, started the worker, waited for the newer successful status and then released the older response. History retained the correct status through the late update, reload and deletion of the older run. PostgreSQL contained one successful node result for the retry. This was an out-of-order HTTP response. The trigger drill separately verified WebSocket delivery.
- `--wall-clock` activated an every-minute UTC workflow, checked one Redis scheduler and observed one success at 20:58 UTC with three workers and one success at 20:59 with one worker. After deleting the schedule, 21:00 produced no execution. This does not cover daylight-saving transitions.
- The base smoke test verified recovery after stopping Redis and PostgreSQL individually, active cancellation in dedicated and direct mode, and one queued job while each worker reached its configured limit. One worker ran five jobs, three workers ran three each, and a single worker then ran five. The backup test authenticated to an isolated test provider with the destination credential and rolled back an interrupted import.

- The `--resize` drill held writes to the disposable database, submitted ten unique jobs and measured active inserts by worker. One worker held three jobs with seven queued. Three workers each held three jobs with one queued. The pool shrank to one before the backlog drained. Ten successful jobs and ten distinct node results were recorded. No runs were missing.
- On the final local image at `282fb66`, the prior image and matching five-migration backup resumed operation with a fresh login and a successful run after 26.88 s. Both the rejected corrupt credential and the rejected old key were expected test cases. The temporary projects and their volumes were removed.

## Local candidate

The table below records the 14 December baseline. See the [15 December drills](#local-drills-on-15-december-2026) for updated results.

Tested the working tree based on `feature/template` at `2bcf9de` on Windows with Linux Docker, Bun 1.3.14, PostgreSQL 15 with pgvector and Redis 7. The local image index digest was `sha256:cbe743e13753aaef474262081dc487c53faa32e25b3014c810cccf7113b6d14c`. It includes unpublished changes. At that point only the demo recovery branch had been pushed. Docker emitted bundle size and browser compatibility warnings about node:vm. Chromium verified a basic workflow and execution history. Complex editor flows remain open.

| Area | Evidence |
| --- | --- |
| Build | Clean frozen installation, shared libraries and Vite production build succeeded. Both TypeScript checks exited 0. No local esbuild binary override. |
| Tests | 131 Bun tests passed across six files with 1,202 assertions. The Git snapshot format preserves node and connection IDs. Workflow identity, owner and timestamps are database metadata. Loop v2 yields one batch per call, then a separate done output. |
| Frontend | 83 files, 789 tests passed, 292 failed, 2 skipped. The earlier run had 690 passes and 391 failures. The same suite now has 99 fewer failures. The cooldown, separate invalid-password case, closed signup, classification cache and Git credential selection tests passed. Failures still include incomplete store doubles, old toolbar controls, missing context providers and editor state. |
| Fresh database | [Smoke test](tests/production-smoke.mjs) ran all six migrations and replayed the runner. Two synthetic users registered and signed in, each received a workspace. The API loaded 25 nodes and the tables held 25 global definitions. The test created workflows and checked persisted execution results. |
| Upgrade | Tested separate PostgreSQL clones of the recovery schema with 24 legacy core nodes, and of the schema through 0001 with waits and identifier removal missing. Both reached five journal entries on two runs before the retry migration was added. Rerun the legacy upgrade drill with 0005 before release. Preserved 24 distinct core names including manual-trigger. Checked scheduled_waits, node_packages, user_ai_settings and the vector index. These fixtures did not include production history or secrets. |
| Retry migration | Started the previous five-migration local image `sha256:70e128c3b8a512f601e5115db84552bfb353edd7dd9dc2dcf687b8cc2a7642a8`. Created an account, workflow and successful execution. Upgraded the API and worker in place. Migration replay left six journal entries and the unique retry index. The same session retrieved the workflow and prior node result with no retry parent, then executed a new run. |
| Node uniqueness | [Transactional SQL test](tests/node-uniqueness.sql) accepted the same name in two workspaces and once globally. It rejected a second copy in the same workspace and a second global copy. |
| Worker | API had no embedded consumer. The headless worker ran as UID 1001, loaded 25 nodes, could write to its three data directories and had no HTTP listener. With it stopped, the API queued a manual trigger despite a client requesting direct mode. Restart recovered `81e5ab14-19e6-4087-b067-d70fe15511cd` on worker `151299581cbe`. History returned SUCCESS with one node result. A cancelled queued job remained cancelled with zero results. Cross-workspace read, cancellation and deletion were denied. Re-cancelling a completed job failed and kept success. Deletion removed the authorized run. The owner could list history and view analytics, logs, debug and export. A second owner saw zero foreign entries, including after joining the first workspace as a member. |
| Password recovery | [Better Auth](https://better-auth.com/docs/authentication/email-password) handled requests and resets. The synthetic Mailpit inbox received the two requested links for the known user. Unknown and known requests returned matching public responses. An expired token and a reused token failed. The old session lost workspace access. Only the new password worked. API logs contained none of the synthetic password or token markers. External SMTP delivery remains unverified. |
| Retry and cancellation | After changing the draft, two concurrent requests to retry one cancelled job returned 201 and 409. Exactly one child completed with the original trigger data and saved node. Foreign access failed. With the first node blocked on a database lock, cancelling in dedicated and direct mode prevented the second node from running. Deleting active work returned 409. An external operation already sent to a provider may still finish. |
| Browser | [Chromium test](tests/browser/check.mjs) signed in, created and reloaded a saved workflow, found a separate pending execution with the worker stopped, cancelled it and retried the saved version. After worker restart, execution `1164f54b-7885-49e9-b9d7-9901ba0fbc58` on worker `22b0e47601d5` reached SUCCESS with one result. History refreshed automatically and retained the outcome on reload. SQL verified one successful node result. A test database trigger blocked deletion of the cancelled source. The API returned 500 and the record survived. Removing the trigger allowed deletion. A second delete returned 404. After reloading, Chromium showed the successful retry and no deleted row. |
| Graph comparison | A manual trigger followed by two Set nodes produced three successful records with matching outputs in direct, dedicated and embedded modes. The last output contained both assigned fields. Stored input fields were null, so the comparison checks input propagation via the output. Dedicated requests for branching, conditional, wait, loop, switch and merge fixtures returned 422 without creating runs. |
| Worker concurrency | Tested unset, empty, numeric, zero, malformed and auto configuration. The headless heartbeat reports worker ID, effective limit and active jobs. The hybrid API reports the same limit. With one, three and then one worker, submitted 6, 16 and 6 runs. A nine-second lock on the disposable result table let us count pending inserts by worker address. Five per worker waited concurrently with one extra job queued. Each batch drained before resizing. All 28 jobs completed with one successful node result per run. This measures a concurrency limit. Sustained throughput, scaling during active work and schedule deduplication remain untested. |
| Dependency outages | Stopping Redis and PostgreSQL individually produced HTTP 503 on readiness and 200 on liveness. A new execution during the Redis outage returned 503 with no extra database row and the worker heartbeat disappeared. After each restart, readiness recovered to 200 and a new queued job completed with one node result. |
| Hybrid | The initial test exposed a route import creating the execution service before registration of built-in nodes. Direct execution incorrectly returned success with zero nodes. Lazy route lookup fixed it. With the standalone worker stopped, direct and embedded-queue runs each persisted one successful manual trigger. |
| Backup | Exported 1,001 distinct owned workflows and one authorized environment. Another workspace and a different member's records stayed out. A synthetic credential value stayed out. Invalid version and unrelated environment parent were rejected, the failed import rolled back and valid import created a new inactive workflow and linked draft. Credentials require reconnection. JSON exports can contain sensitive workflow text and variables. |
| Installer | [Installer test](tests/installer-smoke.mjs) generated a temporary Compose project, checked pgvector and separate secrets, verified Compose syntax and checked a second invocation refused to overwrite the secrets. Checked resolved source, dedicated, published and generated Compose configurations. All four keep Redis and PostgreSQL ports private, use named volumes without the Docker socket and run application services as 1001:1001. The implicit development override binds database and Redis ports to loopback. No published image was installed. |
| CI | Workflow files parse locally. Pull requests run separate checks and the Docker integration job. Publishing depends on checks and smokes the same loaded image before tagging. Fixed recursive lint invocation. The first local lint run reported 10,145 errors including generated and vendored files. After correcting ESLint configuration and source issues, the five workspaces reported 364 errors and 3,107 warnings. Unused variables account for 299 errors. The candidate must pass both Docker and Chromium checks before publication. Hosted execution, lint remediation and a deliberate failing-release drill remain open. |

## Local drills on 15 December 2026

These results use unpublished snapshots of the working tree on Windows with Linux Docker, PostgreSQL 15 with pgvector, Redis 7 and Bun 1.3.14. The working tree continued changing during the checks. Rebuild and rerun everything against a single immutable release before publishing.

| Image or scope | Observed outcome |
| --- | --- |
| `final15` · `sha256:c2a06f5957e619efdafaed14b89c7e3956b9a548c79287bfb7b2ffe18bbe0dc2` | [Pilot](tests/pilot.mjs), encrypted restore and [alert drill](tests/alert-drill.mjs) passed on isolated services. One initial Compose boot reported an unhealthy API. The subsequent clean start passed. The original boot failure has no confirmed cause. |
| `rc15` · `sha256:7f8c19eab564501f45734a6a84bf29c425934d48b7056bf541c3ae55caa3b371` | [Schema](tests/schema-drill.mjs), [isolation](tests/isolation.mjs), [failed enqueue](tests/enqueue-drill.mjs), execution parity, Chromium, upgrade and rollback passed. A separate process rejected BullMQ insertion after writing Redis state. No job, Redis context or database row remained. Dedicated production processes require an explicit Redis target. |
| `catalog15` · `sha256:96f217ab0a6dc5293de0b807efaf9eaec8b2948639a234cbe86b5ef5b3974e8a` | Standard smoke passed. Covered fresh install, replay, recovery mail, enqueue rejection, concurrent retry deduplication, Redis and PostgreSQL outages, active cancellation, worker distribution, hybrid execution and backup import. |
| `integration15` · `sha256:2fe0713b37a512dd4e8d96271cc20c10d1d469f752c3422e9cc1f464041d3311` | The [catalog drill](tests/catalog-drill.mjs) installed a bundled Delay node twice in one workspace. The second account had no access and could not remove it. A dedicated worker executed both nodes. Independent installation and removal in each workspace left zero references. The drill exercises the package service and REST workflow execution. UI package management remains unverified. |
| Local source checks | Shared SDK and both TypeScript builds passed after reconciling optional node style metadata. Focused backend tests passed 132 cases. Three [operations tests](tests/ops.test.mjs) passed. Lint exited 0 with 3,093 warnings. The current backend lint configuration excludes the mirrored official catalog. Lint previously reported 191 errors on those files. All 221 mirrored files matched the local source registry using `node scripts/sync-official-nodes.mjs --check`. Matching hashes do not establish source quality. |
| Upgrade and rollback | Upgraded from the five-migration image below. Verified replay, pre-upgrade history, fresh login and a new workflow run. Restored the five-migration dump into another database with Redis DB 11 and the previous image. Login, previous history and a new run passed in 22.64 s. The synthetic post-snapshot run was absent as expected. Production writes must be reconciled before cutover. |
| Manual schema compatibility | Applied historical node and AI scripts in a separate database. Duplicate global records caused migration rollback. Repaired the synthetic conflict, replayed twice, verified preserved data and checked column types, nullability, constraints, foreign keys and indexes against Drizzle for nodes, node_packages and user_ai_settings. |
| Authorization | Two accounts and two workspaces exercised owner, member and viewer rules. Cross-workspace updates, duplication and deletion were denied even for the same owner. Tests checked member-created workflows, shared credential metadata, rejected grants to non-members, revocation, import/export permissions and the absence of the marker in exported JSON and logs. Endpoint coverage remains incomplete. |
| PostgreSQL row-level security | Defer enforcement until a non-owner application role and a transaction-local tenant identifier are available on every query path. The current pool and background workers share connections across tenants. Session-level settings risk reusing the wrong workspace. Test denial without context, pool reuse, background jobs and privileged maintenance before enabling policies. |
| Shutdown and crash | `drain16` · `sha256:205b587d908c9b9fca884933b78083852121d1bea4c4521f5fac8bae0cbeaaf5` passed the standard smoke, backup, monitoring and interruption drills. In-flight HTTP writes completed during worker shutdown (10.084 s including restart) and direct API shutdown (8.031 s). Readiness and a new POST returned 503 during API drain. After SIGKILL the replacement worker marked the interrupted run and node as failed in 63.770 s. The recorded error was OUTCOME_UNKNOWN. No downstream node ran. Both retry routes returned 409. The test provider accepted exactly three writes across three independent runs. The first drain fixture used an unconfigured Set step and ended in error. After configuring the step the drain passed twice. An earlier crash drill took 89.913 s. Recovery assumes the job and Redis context survived. |
| Request correlation | `trace15` and `drain16` linked HTTP method, route template, response status and duration by request ID to worker, execution and revision on both successful and failed local provider requests. The [backup drill](tests/backup-drill.mjs) searched file and console logs for synthetic inputs, outputs, errors, plain and encoded credentials. No markers were present. Other unstructured log paths still need review. |
| Cancellation | One early direct cancellation check found no persisted node record after a fixed delay. Its cause was unconfirmed. Updated the drill to wait for the in-flight node and its terminal SQL state. The focused and complete reruns showed exactly one cancelled node and no downstream execution in both modes. |
| Operational alerts | Mailpit received worker, pending queue and readiness alerts addressed to the demo administrator. Each resolved once. Repeating every sample produced no duplicates. The drill stopped the worker, enqueued two jobs, restarted it and stopped Redis temporarily. The monitor recorded API and worker version 1.0.23-alpha and matching local build identifiers. Worker heartbeat age at baseline was 8,055 ms for local-trace15 and 1,473 ms for local-drain16. Both had an empty queue. No external email or live monitoring schedule was configured. |
| Worker placement | The live demo uses an embedded consumer. Dedicated mode in Docker ran one API with a null worker and separate worker containers. See the [updated graph coverage](#graph-and-wait-verification) for the later candidate. |

### Ten-run pilot

The evening pilot used the `scope19` image. Automatic embedding downloads were disabled in the disposable test environment. The agreed ceiling was 10 concurrent runs, with p95 acceptance below 1 second, no missing or duplicate jobs, recovery within 30 minutes and a recovery point within 24 hours. The fixture used a manual trigger and two Set nodes. Each mode had one warm-up followed by three batches of one and three batches of ten. The host reported an AMD Ryzen 9 5900X with 24 logical CPUs. Worker concurrency was five per replica. These are local short-run results. They are insufficient to size production.

| Mode | Concurrent | Runs/s | Acceptance ms p50 / p95 / p99 | Completion ms p50 / p95 / p99 | Start to first node ms p50 / p95 / p99 |
| --- | ---: | ---: | --- | --- | --- |
| Dedicated, 1 worker | 1 | 10.17 | 21 / 22 / 22 | 96 / 105 / 105 | 17 / 18 / 18 |
| Dedicated, 1 worker | 10 | 28.30 | 74 / 146 / 147 | 291 / 450 / 452 | 77 / 197 / 223 |
| Dedicated, 3 workers | 1 | 5.55 | 21 / 26 / 26 | 183 / 188 / 188 | 37 / 44 / 44 |
| Dedicated, 3 workers | 10 | 7.83 | 241 / 340 / 363 | 1157 / 1309 / 1340 | 190 / 276 / 305 |
| Direct | 1 | 7.08 | 43 / 49 / 49 | 138 / 148 / 148 | 12 / 14 / 14 |
| Direct | 10 | 18.29 | 138 / 205 / 270 | 422 / 625 / 653 | 21 / 53 / 56 |

All 102 distinct executions succeeded and produced 306 successful node records with the expected final output. The client polled every 50 ms, so observed completion includes polling delay. The first-node interval includes persistence and startup work. At concurrency ten the three-worker stage was slower in this sample. Earlier `scope17` measurements showed 35.62 runs/s with three workers and 30.18 runs/s with one. Repeat on dedicated hardware before attributing the difference to code or adjusting worker defaults.

After 34 jobs, the drill encrypted a PostgreSQL custom dump in memory and rejected a damaged archive and a wrong key. Restoring to a fresh database and Redis DB 10 preserved 34 of 34 executions and 102 node results. Readiness took 15.872 s, with a snapshot age of 16.200 s. A restored session, saved synthetic credential validation and a successful workflow were confirmed within 23.400 s of the stop request. No jobs arrived during backup. This establishes a point-in-time restore on synthetic data. It does not measure continuous production RPO, filesystem recovery, provider access or pending-job reconciliation. See [local recovery instructions](ops/README.md).

The evening tests used separate local images. The full local run on `scope17` included both Chromium drills. The unchanged image ID was checked throughout the run. This confirms a local build from the working tree. The [later hosted run](#hosted-staging-checks) passed. Deployment remains outstanding.

### Four workload comparison

The [capacity harness](tests/capacity.mjs) ran in a separate disposable Compose project on the same Ryzen 9 5900X host, Linux Docker, Bun 1.3.14 and PostgreSQL 15. Worker concurrency remained five. All workloads used synthetic data. Each mode and fixture had one warm-up, then three batches of one and three batches of ten. A batch fully drained before the next started. Completion includes up to one 100 ms polling interval plus request processing. The first-node interval includes work outside the queue.

The small and large transforms add a field to an object containing a 16-byte or 65,536-byte string. The other workflows call the same authenticated local provider three times with a 100 ms delay per reply. One fans out into three branches then merges in order. The other chains the requests. Both engines currently traverse a single graph sequentially.

The comparison used a retained image built before the trigger and preview routing changes, `loop1` (`sha256:4e3ab22d2a96ccbd5ca71456f043662efaaf23bb45e40f4d80a6bfae7076cb61`). The earlier image was measured after the candidate using the same harness. It also passed 408 executions and 1,530 node records, with a worst p95 acceptance of 144 ms. In the three-worker 64 KiB stage, observed p95 completion increased from 313 ms on the baseline to 687 ms on the candidate. The direct 64 KiB stage moved in the opposite direction, from 550 ms to 255 ms. Profile the slower stages before tuning or claiming a regression.

At ten concurrent requests, the `scope19` run produced these measurements. Each cell gives completed runs per second, p95 acceptance in ms and p95 observed completion in ms, in that order. The [full sample summary](tests/capacity-2026-12-15.csv) includes p50, p95 and p99 for both concurrency levels.

| Workload | Direct | One worker | Three workers |
| --- | ---: | ---: | ---: |
| Small transform | 27.98 / 157 / 412 | 21.34 / 120 / 499 | 34.06 / 74 / 377 |
| 64 KiB transform | 41.30 / 87 / 255 | 23.25 / 93 / 448 | 18.05 / 146 / 687 |
| Three branches and join | 13.80 / 116 / 796 | 8.51 / 97 / 1,234 | 11.31 / 91 / 933 |
| Three dependent calls | 14.77 / 81 / 717 | 8.62 / 88 / 1,186 | 13.14 / 102 / 831 |

All 408 executions and 1,530 node records passed the count and output checks. P95 acceptance remained under one second across all 24 stages. Three workers improved the delayed workloads in this sample but reduced throughput for the larger transform. The variation between short runs and the separate recovery pilot rules out a sizing recommendation. CPU, memory, provider time, queue wait, database contention and Redis traffic still need independent measurements under sustained mixed traffic.

## Portable imports

On 15 December, Docker image `import15` (`sha256:e750a498c746d054f7959c2ff4b450bc8a72d724cc73a182ee8927f2875e5e84`) passed the [portable import drill](tests/backup-drill.mjs). Both test accounts used disposable workspaces. The API rejected foreign credential IDs, a mismatched credential type, missing variable references, a dangling connection, duplicate environments and an unsupported file format. An injected environment-insert failure returned HTTP 500 and left destination counts unchanged. A valid import returned complete. A repeat returned 409 without adding rows.

A dedicated worker executed the imported HTTP workflow against a local test service accepting only the destination credential. Both workflow and environment graphs pointed to the new workflow, environment, variable and explicitly selected credential. The export held credential metadata only. Neither synthetic password nor the encoded destination authorization value appeared in the exported JSON, execution response or captured container logs. An import without bindings returned partial and removed both legacy and declared authentication references. The workflow stayed inactive. These results cover the supported references in the fixture. They do not establish that arbitrary strings in custom nodes or variables are safe to publish.

## Upgrade and credential rotation

On 15 December, the `pre-retry` image and the six-migration `rotate15` image (`sha256:4dede468cf1350996b0d9d7bafac45d91e2720c23cf961fe577dcd844dd23b59`) passed the [upgrade drill](tests/production-smoke.mjs). Both used synthetic data. Checked fingerprints of the workflow, owner and viewer permissions, encrypted credential, schedule, pending wait and execution history before and after the migration and on rollback. A separate [partial clone](tests/partial-upgrade.mjs) already had the new column and two duplicate retry parents. PostgreSQL rejected the unique index. Five journal entries and both rows remained intact. Repairing the synthetic conflict and replaying twice left six entries and one working index.

The [offline rotation](ops/README.md#credential-portability-and-offline-rotation) dry run left the database unchanged. A corrupt row caused the transaction to roll back. A successful rotation converted the original CBC record and re-encrypted the newer GCM record. Validation with the old key failed. The restarted application validated both saved credentials and completed another run. Restoring the previous image, pre-upgrade database and matching old key on a fresh Redis database took 17.275 seconds through sign-in and a successful run. No live keys or data changed.

## Failed jobs and browser recovery

Docker image `queue15` (`sha256:b45559c03bfc54235a35d5126d9dd1c59bc6e77472f3ad272fef2e7cd6dc0c73`) passed the full 10-concurrent pilot, isolation and Chromium drills. The encrypted backup retained 34 of 34 executions. A fresh database and Redis DB 10 became ready in 16.790 seconds. The session, saved test credential and new successful execution were verified after 24.163 seconds. This is a local recovery drill with a fresh snapshot. A scheduled backup's age and a live provider remain unverified.

- A viewer could neither retry nor dismiss a failed job. The same user in a different workspace and another creator in the same workspace could neither inspect nor control it. The owner saw one failed attempt, sanitized cause, creation and completion times. Restoring write access allowed one successful retry from the stored snapshot. Repeating the request returned HTTP 409. Dismissing twice returned 200 then 404 and the original failed execution remained available. The queue retains 50 failures. Retrying starts the entire saved workflow, including any external writes.
- Chromium completed sign-in, save, reload, queued cancellation, retry, failed deletion rollback, deletion and history reload. Recovered execution `94600f34-4f1c-4f70-8592-1f94ef955e91` ran on worker `febe36f9d440`.
- One isolated Compose startup reported an unhealthy API while the browser drill was booting separately. A clean rerun passed. The PostgreSQL probe now checks TCP on the final database to avoid accepting the temporary local socket during initialization. The cause of the intermittent boot failure has not been confirmed.

## Worker and scheduler isolation

Local image `access15` (`sha256:ffc090ecff05e59aaa24c3cc295f984ac4fa7e7ce94aa66a649ca9a2e9d336dc`) passed the Redis, linear parity and isolation drills. Both dedicated and embedded queues produced the same inputs and outputs as direct execution. Unsupported graphs were rejected before a run was created.

- The authenticated Redis test used port 6382 and database 8 with a synthetic password containing reserved characters. Execution, schedule and wait queues shared the database. Socket.IO and execution pub/sub used the DB-specific prefix. Database 0 stayed empty. Client option tests cover TLS, IPv6 and invalid inputs. A live TLS handshake remains untested.
- The first drill exposed a destructive startup operation in the scheduler. Reconciliation now updates individual schedulers. Two synthetic schedules survived a single-workflow sync. Deactivating one left the other intact, including after API restart. No live trigger was fired.
- The [isolation drill](tests/isolation.mjs) denied access to another creator's workflow, paused runs, node execution, run progress, deletion and cancellation in the same workspace. Socket subscription succeeded for the owner and failed for the other member. A role downgrade from member to viewer after enqueue prevented execution and left zero node records.
- The browser check on this image reported a paused-run request for a new workflow. The editor now defers that request until the workflow has a persistent ID.

The follow-up image `scope17` (`sha256:da55fd5a291b004751634efbc6184c9e1833a70d69e4b4c219adbd1a4ee90675`) passed the full isolation drill. The test used the membership API for both uppercase viewer and lowercase member roles. Invalid roles, owner assignment and a self-promotion attempt failed. Membership removal cleared the direct credential grant and disconnected the subscribed Socket.IO client. On reconnect the subscription was denied and the member retained access to their own separate workspace. Role changes and removals disconnect all of that user's sockets to prevent stale subscriptions. Replicated API delivery remains unverified.

## Test repairs

On 15 December, the root command passed all 221 backend tests in 15 files with 1,553 assertions and 1,183 frontend tests across 84 frontend suites. Both suites ran without skips. The node package command passed 32 tests, some shared with the backend suite. The five operations tests, three release gate tests and both TypeScript checks passed. Lint exited successfully with 2,950 warnings. The official catalog exclusion described above still applies. The latest sync check matched 268 catalog files.

- The backend runs all source tests with Bun file isolation. Git tests use temporary directories, synthetic workflow permissions and credential responses. A real repository test covers new untracked files. Agent tests simulate tool calls and final text through the installed AI SDK.
- Loop v2 produces successive batches and a separate done output. Git round trips preserve node and connection IDs. Workflow ID, owner and creation and update timestamps belong to the database and are excluded from the snapshot.
- Editor tests exercise shared stores, real event handling with a simulated socket, save ordering, dirty state, read-only controls and file validation. The two skipped tests now exercise toast cleanup and node testing. A high-parallelism run exposed a dialog test that typed inside a retry callback. It now waits for the field and types once. Vitest uses up to four workers.
- Source control shows incoming commits on a clean local branch. Sync stops after conflicts even if the server returns no conflict details.

The local Docker image `scope15` (`sha256:0a0613f3b23cd03f0467691bd44eb5904bdd191f8f6bed86506e11f44bc7d2f8`) passed the isolation and Chromium drills. These covered Git ownership and credential metadata, AI conversation privacy, revocation, sign-in, save, reload and dedicated worker recovery. The successful browser run was `10f31f14-d23b-40f0-9221-05343484b100`. This image predates the final Git and Redis changes.

## Frontend failure groups

The earlier Vitest run on 15 December collected 1,173 tests in 83 files. 926 passed, 245 failed and two were skipped. All suites loaded. The table counts every failed assertion once, grouped by the first issue in its suite.

| Failures | Affected behavior | Repair |
| ---: | --- | --- |
| 55 | Four editor suites fail in validation | Apply store selectors in fixtures and provide workflow nodes and connections before testing editor behavior. |
| 42 | Error handling, visual states and screen readers | Provide the current getNodeVisualState contract, then verify actual accessible labels and feedback. |
| 39 | Toolbar and editor integration | Supply sidebar providers and move assertions for transferred actions to the controls that own them. |
| 23 | Git changes, conflict dialog and source control | Check current file grouping, staging and synchronizing changes, conflict resolution and error messages. |
| 30 | Hover and disable controls | Test actual interactive buttons, keyboard focus, disabled state and visibility. |
| 16 | Custom node toolbar and disable fixtures | Supply the registry, workflow and selected node to store selectors. |
| 14 | CustomNode and DynamicNodeTypes | Provide React Flow context and the current edge hooks. |
| 12 | Workflow execution store | Migrate removed executeWorkflow calls to the current trigger entry point. Check persisted execution, stop and validation outcomes. |
| 10 | Custom node page, list and integration | Verify installed catalog, search, empty state and errors after the catalog migration. |
| 4 | Layout | Provide required sidebar context and verify navigation. |

The former NodePalette and NodeConfigPanel tests now exercise NodeSelectorContent and NodeConfigDialog. The canvas inserts by selecting a button and keeps groups visible. The tests cover the current search, filtering, selection, grouping and Escape behavior. The dialog tests use the real store and validation logic with substitute field widgets. They cover saving, credential replacement, disabled nodes, read-only controls, tab changes and confirmed or cancelled deletion. The former skips for enhanced NodeTester and Toast auto-close were restored and passed. Fixed a delayed rotation callback after unmount, stale monitoring state, reconnect handling, import warnings and execution progress leaking across runs with the same node ID. The 96-test focused run passed before the socket fixes. The later full run passed the socket suite. The Git panel tests exercise rendered components and commit validation reports whitespace and length errors inline.

An independent rollback rehearsal with this same image restored the previous five-migration image and matching backup, accepted a fresh login and completed a new run in 17.173 seconds. The forward upgrade, deliberate migration error and repair, credential rotation with a corrupt-row rollback, rejection of the old key and validation after restart all passed. A forced worker stop took 89.853 seconds to reach the uncertain terminal state. The API drain took 6.536 seconds and the dedicated worker drain took 8.107 seconds including restart.

## Local backup and release checks

The full local check completed at 18:34 CET on 15 December. Docker image `scope17` retained ID `sha256:da55fd5a291b004751634efbc6184c9e1833a70d69e4b4c219adbd1a4ee90675` across all twelve Docker drills. Fresh install, linear parity, backup import, interrupted writes, authenticated Redis, schema, workspace revocation, package isolation, local alerts, Chromium editor recovery, Chromium marketplace and the 10-concurrent pilot passed. The monitor reported version 1.0.23-alpha, local build identifier local-scope17, worker age 6,353 ms and no pending work at baseline. The additional Compose database CLI check and expanded operations suite ran separately during this verification and are now included in the script. Tests used local fixtures. No registry push occurred.

The [backup CLI drill](tests/database-backup-smoke.mjs) used a new PostgreSQL 15 container without a host port. Three dumps retained the newest two encrypted archives. Restoring each into a separate database yielded two and three rows respectively while the source kept its fourth row. Checks cover wrong keys, tampering, clock skew, incomplete writes, destination restrictions and a snapshot age of 24 hours. Installations still need a live schedule, separate key recovery and an inventory of non-database assets.

Both workflows call [the same verifier](tests/verify-candidate.mjs). It runs installer, operations, backup, Docker and browser checks including the marketplace. The release workflow adds the capacity pilot. It signs into the registry only after the verifier returns a Docker image ID, verifies that ID against the candidate and uses the ID for tagging. Local tests simulated a worker drill failure and a tag change during testing. Neither produced a verified ID. The same failure test passed in hosted CI. Registry publishing and a separate Coolify staging deployment remain unverified.

## Graph and wait verification

The [graph drill](tests/graph-parity.mjs) and [timer drill](tests/timer-drill.mjs) passed on local Docker image `scope18` (`sha256:6e118cf5bf70ebc85896ab2a220e6d92fc1108b797d8edfd6052fc3185acb416`). These results supersede the earlier linear-only comparison.

- Direct, embedded and dedicated execution agreed on the chain, an ordered diamond join, If/Else and Switch with inactive branches, a loop over three items in two batches and a failure followed by a retry. The join wrote once. The loop wrote twice and completed once. The retry wrote once. The tests compared recorded node data and terminal states. Where raw inputs were absent they checked propagation through expected outputs. Six unsupported fixtures returned HTTP 422 with no execution row.
- Each mode resumed the saved timer snapshot exactly once after a draft edit. Cancelling a paused run cancelled the pending wait and kept the downstream node from running. A dedicated run stayed paused across an API restart while the worker was down. Another expired after the actor was downgraded to viewer.
- An authenticated editor socket, a transient single-node run, an injected schedule occurrence and a standalone preview accumulated in Redis with the worker stopped. After restart the editor received both completion events and the preview returned its result. An HTTP webhook returned the last node's computed JSON, including separate global and workflow-local values for the same key. SQL execution IDs matched worker log entries. Injecting one occurrence tests delivery. Calendar accuracy, missed ticks and daylight-saving transitions still need their own tests.
- A member using two workspaces saw each workspace's own variable in previews. A bulk write in one left the other unchanged. A viewer could not start a preview. The same actor authenticated to a synthetic provider in the credential's workspace and failed to use that credential in the other workspace.

The subsequent local image `scope19` (`sha256:9fbddac7dbc137c705c586b3d775312bf78e651652e646715a8383cb028efa24`) also routed the polling callback through the worker. The [trigger drill](tests/trigger-drill.mjs) passed on this image. The polling fixture used a deterministic Set node, verified the worker trace and captured the result immediately before downstream dispatch. Real provider polling remains untested. The API still owns scheduling and accepts HTTP and socket requests. Every dedicated job enters the worker's trace context with an execution ID and worker hostname. The live demo remains on a different revision.

### Evening regression checks

The updated backend passed 224 tests in 16 files with 1,561 assertions. The frontend passed 1,183 tests in 84 files. Both TypeScript checks passed. Lint reported 2,929 warnings and zero errors. All eight operations and release-gate tests passed, including a deliberate verification failure. Installer and local backup CLI checks passed.

`scope18` passed the isolation, catalog, authenticated Redis, schema, backup import, provider interruption, local alert and both Chromium drills. Mailpit received three simulated alerts and three resolutions. The drill sent no external mail. A Windows test process exited during the Redis outage portion of the base smoke test. After cleanup, the full base test passed on `scope19`, including recovery after Redis and Postgres outages and one, three and one workers with a queued job at each stage. The graph and wait comparisons also passed again on `scope19`. These separate runs do not constitute a complete release gate on a single image.

The `scope19` base test cancelled a queued job before dispatch and confirmed zero node records. A late cancellation of a successful run was rejected and left it successful. For an active run, a database lock held the first insert during cancellation. After release the node was cancelled and its successor did not start. The [timer drill](tests/timer-drill.mjs) covered the paused case. The separate `--provider-cancel` drill cancelled an active HTTP request after the synthetic provider accepted a POST. Once its delayed response arrived, both direct and dedicated runs still showed `CANCELLED`, one accepted write each and no downstream node. A cancellation cannot retract a provider write.

## Reproduce

From the repository root with Node 22+, Bun 1.3.14 and Docker Compose with support for `!override` (tested 2.40.3). The Docker smoke test uses temporary project names, synthetic records, isolated volumes and loopback HTTP. It removes its own volumes on completion. It must never be repointed to an existing installation.

```sh
bun install --frozen-lockfile
bun run build:shared
bun run typecheck:backend
bun run typecheck:frontend
bun run lint
bun run test
bun run test:nodes
bun run build:frontend
node --test tests/ops.test.mjs tests/release-gate.test.mjs
node tests/database-backup-smoke.mjs
node tests/installer-smoke.mjs
docker build --build-arg GIT_SHA=local --build-arg VERSION=local -t nodedrop-candidate:local .
node tests/production-smoke.mjs
node tests/production-smoke.mjs nodedrop-candidate:local --parity
node tests/production-smoke.mjs nodedrop-candidate:local --wait
node tests/production-smoke.mjs nodedrop-candidate:local --triggers
node tests/production-smoke.mjs nodedrop-candidate:local --schema
node tests/production-smoke.mjs nodedrop-candidate:local --redis
node tests/production-smoke.mjs nodedrop-candidate:local --backup
node tests/production-smoke.mjs nodedrop-candidate:local --cancel
node tests/production-smoke.mjs nodedrop-candidate:local --provider-cancel
node tests/production-smoke.mjs nodedrop-candidate:local --interrupt
node tests/production-smoke.mjs nodedrop-candidate:local --isolation
node tests/production-smoke.mjs nodedrop-candidate:local --catalog
node tests/production-smoke.mjs nodedrop-candidate:local --alerts
node tests/production-smoke.mjs nodedrop-candidate:local --pilot
node tests/production-smoke.mjs nodedrop-candidate:local --capacity
npm ci --prefix tests/browser --ignore-scripts
node tests/browser/node_modules/playwright/cli.js install chromium
node tests/production-smoke.mjs nodedrop-candidate:local --browser
```

To repeat the upgrade test, tag the five-migration baseline above as `nodedrop-candidate:pre-retry`. Run `node tests/production-smoke.mjs nodedrop-candidate:local --upgrade-from nodedrop-candidate:pre-retry` in a checkout with both local images available.

To repeat the full release gate locally, build the image above, install the locked browser dependencies and Chromium, then run `node tests/verify-candidate.mjs --release`. It never pushes an image.

The root command `bun run test` runs Bun first and then non-watch Vitest. To diagnose either independently, run `bun run test:backend` or `bun run test:frontend`.

## Execution lifecycle

Each request runs under an actor and a workspace. The API resolves the saved workflow and permissions. In dedicated mode it validates the graph, prepares a `QUEUED` database row for saved executions, creates Redis state and awaits BullMQ acceptance. A failed enqueue returns an error and removes provisional state. The API cannot switch to direct execution when queueing fails.

| Entry point | Identity and version | Result owner |
| --- | --- | --- |
| REST execution and scheduled occurrence | The producer issues a UUID and captures the saved graph, starting node and trigger data. Schedule delivery rechecks the active job and workflow. | The worker claims the matching queued row and records node and terminal results. |
| Editor socket | The server checks ownership of the saved workflow. The accepted graph can include submitted draft edits. | The worker sends events under the returned ID. History is optional. |
| Webhook | TriggerManager reserves an ID and passes it through the engine, queue and worker. | A waiting caller observes terminal status and retrieves the last result from Redis. The HTTP deadline does not cancel the underlying work. |
| Single-node execution and standalone preview | A workflow node uses an execution ID and transient state. A standalone preview uses an internal job ID and workspace-scoped credentials. | The worker publishes the single-node result to subscribers. A preview waits up to 30 seconds for an ephemeral reply. A timeout can leave an external effect uncertain. |
| Timer continuation | The original execution ID and saved graph remain in force. The scheduler delivers the wait and a worker checks membership and claims the pending record. | The worker resumes from persisted outputs. The database guards against duplicate claims and cancellation. |
| Explicit retry | A new execution ID links to the original with `retryOf`. The retry uses the original snapshot, actor scope and trigger input. | A worker executes the child. Concurrent retries cannot create two children. An uncertain provider outcome requires reconciliation. |

For a saved run, `execution-v1` identifies the snapshot format. The snapshot contains the submitted nodes, connections, starting node and routing mode. It does not freeze credentials or node package versions. The executor owns `RUNNING`, node results, `PAUSED` and the final `SUCCESS` or `ERROR`. The cancellation handler can claim an unfinished run as `CANCELLED`. A timer claim moves a paused run back to running. Terminal rows take precedence over a delayed completion message. Redis and sockets carry progress. Postgres holds saved history. Hybrid mode also allows direct startup, in which the API's engine owns running and terminal transitions, or explicit use of the embedded queue.

Keep hybrid as the demo default. Dedicated mode supports connected acyclic graphs with one start, ordered joins, conditional branches, one loop with separate linear body and completion paths, and timer waits in linear saved graphs. Reject unsupported layouts before dispatch. Do not assume a provider can undo a write sent before cancellation. Verify multi-replica delivery, prolonged outages and editor reconnects before rollout.

Before any public release, complete the unchecked [production checklist](TODO.md). In particular, verify full workspace enforcement and external SMTP delivery, rehearse a hosted rollback with representative data, verify scheduled local backup restoration and external alert delivery, then run capacity tests against agreed targets. The controlled backlog gives no throughput guarantee.
