import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";

export async function operations({ a, b, sql, literal, providerKey, compose }) {
  async function until(fn, expected) {
    for (let i = 0; i < 50; i++) {
      if (await fn() === expected) return;
      await delay(240);
    }
    assert.equal(await fn(), expected);
  }
  const metrics = "system/operations";
  const subscription = "executions/notifications/failures";
  const setAlerts = (enabled, status = 200) => a.call(subscription, { enabled }, [status], a.ws, "PUT");
  await b.call(metrics, null, [403]);
  await b.call(subscription, null, [403], a.ws);
  await setAlerts(true, 403);
  sql("UPDATE users SET role='admin',email_verified=true WHERE id=" + literal(a.user));
  await a.call("auth/sign-in/email", { email:a.email, password:a.password });
  await setAlerts(true);
  assert.equal((await a.call(subscription)).enabled, true);
  assert.equal((await b.call(subscription)).enabled, false);
  const cred = await a.call("credentials", { name: "Synthetic API", type: "httpBasicAuth",
    data: { username: "test", password: providerKey } });
  const node = (id, type, parameters = {}) => ({ id, type, name: id, parameters, position: { x: 0, y: 0 } });
  async function flow(owner, count) {
    const nodes = [node("start", "manual-trigger")], connections = [];
    for (let i = 0; i < count; i++) {
      const id = "call" + i;
      connections.push({id,sourceNodeId:nodes.at(-1).id,targetNodeId:id,sourceOutput:"main",targetInput:"main"});
      nodes.push(node(id, "http-request", { method:"GET", authentication:cred.id, url:"http://test-provider:8080/slow" }));
    }
    const result = await owner.call("workflows", { name: "Operations " + count, active:false, nodes, connections });
    return { workflowId:result.id, triggerNodeId:"start" };
  }
  compose(["up","--wait","--wait-timeout","90","--no-build","--no-deps","--scale","nodedrop-worker=2","-d","nodedrop-worker"]);
  const fast = await flow(b,0), slow = await flow(a,1);
  const send = (owner,body,expected) => owner.call("executions",body,expected,owner.ws,"POST",{"Idempotency-Key":"tenant-key"});
  const [first, second] = await Promise.all([send(a,slow,[200,201,409]),send(a,slow,[200,201,409])]);
  const accepted = first ?? second;
  assert.ok(accepted.executionId);
  assert.equal((await send(a,slow,[200])).executionId,accepted.executionId);
  await send(a,{...slow,triggerData:{changed:true}},[409]);
  assert.equal(sql("SELECT count(*) FROM executions"),"1");
  const jobs = await Promise.all(Array.from({length:5},()=>a.call("executions",slow)));
  await until(()=>sql("SELECT count(*) FROM executions WHERE status='RUNNING'"),"2");
  const other = await send(b,fast,[201]);
  const status = (owner,job)=>owner.call("executions/"+job.executionId).then(row=>row.status);
  await until(()=>status(b,other),"SUCCESS");
  assert.ok(Number(sql("SELECT count(*) FROM executions WHERE status='QUEUED'"))>0);
  for (const job of [accepted,...jobs]) await until(()=>status(a,job),"SUCCESS");
  assert.equal(sql("SELECT count(*) FROM executions"),"7");
  console.log("PASS concurrent idempotency, conflict, tenant scope and workspace fairness");
  const over = await flow(a,3);
  const failed = await a.call("executions",over);
  await until(()=>status(a,failed),"ERROR");
  await a.call("executions/"+failed.executionId+"/retry",{},[409]);
  const port = compose(["port","mailpit","8025"]);
  assert.match(port,/^127\.0\.0\.1:\d+$/);
  const mail = path=>fetch("http://"+port+"/api/v1/"+path).then(r=>r.json());
  await until(()=>mail("messages").then(x=>x.total),1);
  const message = await mail("message/"+(await mail("messages")).messages[0].ID);
  assert.equal(message.To[0].Address,a.email);
  assert.ok(message.Text.includes("/workflows/"+over.workflowId+"/executions/"+failed.executionId));
  assert.ok(!message.Text.includes(providerKey));
  const scratch = script => compose(["exec","-T","nodedrop","sh","-ec",script]);
  scratch("mkdir -p temp/extract/1111111111111 temp/extract/2222222222222 && touch -t 202001010000 temp/extract/1111111111111");
  const graph = literal(slow.workflowId), ws = literal(a.ws);
  sql(`INSERT INTO executions(id,workflow_id,workspace_id,status,finished_at,updated_at,workflow_snapshot)
    SELECT 'old-'||i,${graph},${ws},'SUCCESS',now()-interval '31 days',now(),'{}' FROM generate_series(1,6)i;
    INSERT INTO scheduled_waits(execution_id,workflow_id,node_id,resume_at,wait_type)
      VALUES ('old-6',${graph},'wait',now()+interval '2 days','time');
    INSERT INTO executions(id,workflow_id,workspace_id,status,updated_at,workflow_snapshot)
      VALUES ('lost',${graph},${ws},'RUNNING',now()-interval '1 hour','{"queued":true}');`);
  await until(()=>sql("SELECT count(*) FROM executions WHERE id LIKE 'old-%'"),"1");
  scratch("test ! -e temp/extract/1111111111111 && test -d temp/extract/2222222222222");
  assert.equal(sql("SELECT id FROM executions WHERE id LIKE 'old-%'"),"old-6");
  assert.equal(sql("SELECT error->>'code' FROM executions WHERE id='lost'"),"OUTCOME_UNKNOWN");
  assert.equal((await mail("messages")).total,1);
  const stats = await a.call(metrics);
  assert.equal(stats.redis.connected,true);
  assert.ok(stats.queue.workers>=1);
  const workers = stats.processes.filter(p=>p.role==="worker");
  assert.ok(workers.length>=2);
  assert.ok(workers.some(w=>w.timings.provider?.maxMs>=1700));
  assert.ok(workers.reduce((sum,w)=>sum+(w.timings.queueWait?.count??0),0)>=7);
  assert.ok(workers.every(w=>w.pool.maxConnections>0 && w.timings.poolWait.count>0 && w.diskFreeBytes>0));
  assert.ok(!JSON.stringify(stats).includes(failed.executionId));
  console.log("PASS deadline, unknown outcome guard, orphan handling, bounded cleanup, throttled mail and admin metrics");
  await setAlerts(false);
  assert.equal((await a.call(subscription)).enabled,false);
  compose(["stop","mailpit"]);
  await setAlerts(true);
  sql("UPDATE failure_subscriptions SET last_attempt=NULL; UPDATE executions SET finished_at=now() WHERE id='lost'");
  await until(()=>a.call(metrics).then(m=>m.health.unconfirmedDeliveries),1);
  await setAlerts(false);
  console.log("PASS SMTP outage reported without failing the execution API");
}
