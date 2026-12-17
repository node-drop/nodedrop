import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";

export async function verifyTimers({ a, sql, literal, compose, startHybrid, reconnect }) {
  const node = (id, type, parameters = {}) => ({ id, type, parameters, name: id, position: { x: 0, y: 0 } });
  const set = (id, value) => node(id, "set", { includeInputData: true, values: [{ keyValue: { key: id, value } }] });
  const make = async (mode, duration) => {
    const ids = ["start", "seed", "timer", "after"];
    const body = {
      name: mode + " timer", active: false,
      nodes: [node("start", "manual-trigger"), set("seed", "preserved"),
        node("timer", "wait", { mode: "afterInterval", duration, unit: "seconds" }), set("after", "original")],
      connections: ids.slice(1).map((id, i) => ({ id: "c" + i, sourceNodeId: ids[i], targetNodeId: id,
        sourceOutput: "main", targetInput: "main" })),
    };
    const workflow = await a.call("workflows", body);
    const run = await a.call("executions", { workflowId: workflow.id, triggerNodeId: "start",
      options: { useQueue: mode === "embedded" } });
    assert.equal(run.status, mode === "direct" ? "started" : "queued");
    const id = literal(run.executionId);
    const path = "executions/" + run.executionId;
    const wait = async target => {
      for (let i = 0; i < 80; i++) {
        const data = await a.call(path);
        if (data.status === target) return data;
        if (["CANCELLED", "SUCCESS", "ERROR"].includes(data.status)) break;
        await delay(250);
      }
      const state = sql("select status from executions where id=" + id);
      const nodes = sql("select node_id,status from node_executions where execution_id=" + id);
      const waits = sql("select status, user_id is not null, execution_state is not null from scheduled_waits where execution_id=" + id);
      assert.fail(mode + " expected " + target + " got " + state + " nodes " + nodes + " waits " + waits);
    };
    await wait("PAUSED");
    const waitStatus = () => sql("select status from scheduled_waits where execution_id=" + id);
    assert.equal(waitStatus(), "pending");
    return { path, id, wait, waitStatus, edit: () => a.call("workflows/" + workflow.id, {
      nodes: [...body.nodes.slice(0, -1), set("after", "modified")],
    }, [200], a.ws, "PUT") };
  };
  for (const mode of ["dedicated", "direct", "embedded"]) {
    if (mode === "direct") await startHybrid();
    const cancelled = await make(mode, 4);
    await a.call(cancelled.path + "/cancel", {});
    assert.equal(cancelled.waitStatus(), "cancelled");
    const run = await make(mode, mode === "dedicated" ? 6 : 3);
    await run.edit();
    if (mode === "dedicated") {
      compose(["stop", "nodedrop-worker"]);
      compose(["restart", "nodedrop"]);
      compose(["up", "--wait", "--wait-timeout", "100", "--no-build", "--no-deps", "-d", "nodedrop"]);
      reconnect();
      await delay(6800);
      assert.equal(sql("select status from executions where id=" + run.id), "PAUSED");
      assert.equal(sql("select count(*) from node_executions where node_id='after' and execution_id=" + run.id), "0");
      compose(["start", "nodedrop-worker"]);
    }
    const result = await run.wait("SUCCESS");
    assert.equal(run.waitStatus(), "resumed");
    assert.deepEqual(result.nodeExecutions.map(n => n.nodeId + "=" + n.status).sort(),
      ["after=SUCCESS", "seed=SUCCESS", "start=SUCCESS", "timer=SUCCESS"]);
    const output = result.nodeExecutions.find(n => n.nodeId === "after").outputData.main[0].json;
    assert.equal(output.seed, "preserved");
    assert.equal(output.after, "original");
    assert.equal(output._resumedVia, "timer");
    await delay(1300);
    const stopped = await cancelled.wait("CANCELLED");
    assert.deepEqual(stopped.nodeExecutions.map(n => n.nodeId + "=" + n.status).sort(),
      ["seed=SUCCESS", "start=SUCCESS", "timer=CANCELLED"]);
    assert.equal(cancelled.waitStatus(), "cancelled");
    console.log("PASS", mode, "timer, snapshot, cancellation and exactly one continuation");
    if (mode === "dedicated") {
      const revoked = await make(mode, 3);
      const actor = "workspace_id=" + literal(a.ws) + " and user_id=" + literal(a.user);
      const role = sql("select role from workspace_members where " + actor);
      sql("update workspace_members set role='VIEWER' where " + actor);
      try {
        const denied = await revoked.wait("ERROR");
        assert.ok(!denied.nodeExecutions.some(n => n.nodeId === "after"));
        assert.equal(revoked.waitStatus(), "expired");
        assert.equal(sql("select error->>'message' from executions where id=" + revoked.id),
          "Workflow execution access revoked");
      } finally {
        sql("update workspace_members set role=" + literal(role) + " where " + actor);
      }
      console.log("PASS role downgrade prevented timer continuation");
    }
  }
}
