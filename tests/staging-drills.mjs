import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";

// Run only in the disposable Compose project created by production-smoke.mjs.
export async function verifyCalendar({ a, sql, literal, compose }) {
  const workers = async (count) => {
    compose([
      "up",
      "--wait",
      "--wait-timeout",
      "90",
      "--no-deps",
      "--no-build",
      "--scale",
      "nodedrop-worker=" + count,
      "-d",
      "nodedrop-worker",
    ]);
    assert.equal(
      compose(["ps", "-q", "nodedrop-worker"]).split("\n").length,
      count,
    );
  };
  await workers(3);
  const flow = await a.call("workflows", {
    name: "Calendar test",
    active: false,
    nodes: [
      {
        id: "start",
        type: "schedule-trigger",
        name: "Start",
        parameters: {
          scheduleMode: "cron",
          cronExpression: "* * * * *",
          timezone: "UTC",
        },
        position: { x: 0, y: 0 },
      },
    ],
    connections: [],
  });
  const id = literal(flow.id);
  await a.call("workflows/" + flow.id, { active: true }, [200], a.ws, "PUT");
  const count = () =>
    Number(sql("select count(*) from executions where workflow_id=" + id));
  const completed = () =>
    Number(
      sql(
        "select count(*) from executions where status='SUCCESS' and workflow_id=" +
          id,
      ),
    );
  const schedulers = () =>
    compose([
      "exec",
      "-T",
      "redis",
      "redis-cli",
      "zcard",
      "bull:schedule-jobs:repeat",
    ]);
  for (let i = 0; i < 15 && schedulers() !== "1"; i++) await delay(400);
  assert.equal(schedulers(), "1");
  console.log("Active scheduler at", new Date().toISOString());
  for (const n of [1, 2]) {
    const until = Date.now() + 73000;
    while (Date.now() < until && completed() < n) await delay(1500);
    await delay(2400);
    assert.equal(completed(), n);
    assert.equal(count(), n);
    assert.equal(schedulers(), "1");
    console.log(
      "PASS calendar occurrence",
      n,
      "at",
      new Date().toISOString(),
      "no duplicate",
    );
    if (n === 1) await workers(1);
  }
  const job = sql("select id from trigger_jobs where workflow_id=" + id);
  await a.call("triggers/active-triggers/" + job, null, [200], a.ws, "DELETE");
  assert.equal(schedulers(), "0");
  await delay(63000);
  assert.equal(count(), 2);
  console.log("PASS disabled schedule skipped next minute");
}

export async function holdQueuedResponse(page, executionId) {
  const context = page.context();
  const offline = page.waitForEvent("requestfailed", {
    predicate: (r) => r.url().includes("/api/executions?"),
    timeout: 8500,
  });
  await context.setOffline(true);
  await offline;
  await context.setOffline(false);
  let held;
  await page.route(
    /\/api\/executions\?/,
    async (route) => {
      if (held) return route.continue();
      const response = await route.fetch();
      const data = await response.json();
      const run = data.data.find(
        (e) => e.id === executionId || e.executionId === executionId,
      );
      held = { route, response, status: run?.status };
    },
    { times: 1 },
  );
  for (let i = 0; i < 60 && !held; i++) await page.waitForTimeout(140);
  assert.equal(held?.status?.toUpperCase(), "QUEUED");
  console.log(
    "PASS disconnected poll and captured queued response on reconnect",
  );
  return async (row) => {
    await held.route.fulfill({ response: held.response });
    await page.waitForTimeout(1100);
    assert.ok(
      await row
        .getByRole("cell")
        .first()
        .getByText(/^success$/i)
        .isVisible(),
    );
    console.log(
      "PASS late queued response did not replace successful completion",
    );
  };
}

// Hold only synthetic result inserts long enough to resize a busy pool.
// The tenth run must wait while all nine execution slots are occupied.
export async function resizeUnderLoad({ a, sql, literal, compose, env }) {
  env.EXECUTION_WORKER_CONCURRENCY = "3";
  const scale = (count) =>
    compose([
      "up",
      "--no-deps",
      "--no-build",
      "--scale",
      "nodedrop-worker=" + count,
      "-d",
      "nodedrop-worker",
    ]);
  const waitFor = async (query, expected, limit = 15000) => {
    const end = Date.now() + limit;
    while (sql(query) !== expected && Date.now() < end) await delay(200);
    assert.equal(sql(query), expected);
  };
  scale(1);
  const flow = await a.call("workflows", {
    name: "Worker scale test",
    active: false,
    nodes: [
      {
        id: "start",
        type: "manual-trigger",
        name: "Start",
        parameters: {},
        position: { x: 0, y: 0 },
      },
    ],
    connections: [],
  });
  compose([
    "exec",
    "-d",
    "-T",
    "postgres",
    "psql",
    "-XqAt",
    "-v",
    "ON_ERROR_STOP=1",
    "-U",
    "postgres",
    "-d",
    "node_drop",
    "-c",
    "BEGIN; SET LOCAL lock_timeout='2s'; LOCK TABLE node_executions IN SHARE MODE; SELECT pg_sleep(25); COMMIT;",
  ]);
  await waitFor(
    "select count(*) from pg_locks where relation='node_executions'::regclass and mode='ShareLock' and granted",
    "1",
    2500,
  );
  const batch = await Promise.all(
    Array.from({ length: 10 }, () =>
      a.call("executions", { workflowId: flow.id, triggerNodeId: "start" }),
    ),
  );
  assert.equal(new Set(batch.map((j) => j.executionId)).size, 10);
  const ids = batch.map((j) => literal(j.executionId)).join(",");
  const active =
    "select count(*) from pg_locks l join pg_stat_activity a on a.pid=l.pid where l.relation='node_executions'::regclass and not l.granted and l.mode='RowExclusiveLock' group by a.client_addr order by count(*)";
  const queued =
    "select count(*) from executions where status='QUEUED' and id in (" +
    ids +
    ")";
  await waitFor(active, "3");
  assert.equal(sql(queued), "7");
  console.log("PASS one worker processing three jobs, seven queued");
  scale(3);
  await waitFor(active, "3\n3\n3");
  assert.equal(sql(queued), "1");
  console.log("PASS three workers processing three jobs each, one queued");
  scale(1);
  assert.equal(compose(["ps", "-q", "nodedrop-worker"]).split("\n").length, 1);
  await waitFor(
    "select count(*) from executions where status='SUCCESS' and id in (" +
      ids +
      ")",
    "10",
    40000,
  );
  assert.equal(
    sql(
      "select count(*) || '/' || count(distinct execution_id) from node_executions where status='SUCCESS' and execution_id in (" +
        ids +
        ")",
    ),
    "10/10",
  );
  assert.equal(
    sql(
      "select count(*) from node_executions where execution_id in (" +
        ids +
        ")",
    ),
    "10",
  );
  console.log(
    "PASS scale-down started under load, ten successful executions and exactly ten node results",
  );
}
