import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { randomBytes } from "node:crypto";

// All accounts, memberships, records and secrets are disposable test data.
export async function verifyIsolation({ a, b, sql, literal, compose }) {
  const marker = randomBytes(24).toString("hex");
  const fixture = { name: "Isolation", active: false, connections: [], nodes: [
    { id: "start", type: "manual-trigger", name: "Start", parameters: {}, position: { x: 0, y: 0 } },
  ] };
  const secret = { name: "Test secret", type: "httpBasicAuth", data: { username: "test", password: marker } };
  const credential = await a.call("credentials", secret);
  assert.ok(credential.id && !JSON.stringify(credential).includes(marker));
  const path = "credentials/" + credential.id;
  const grant = { userId: b.user, permission: "USE" };
  await a.call(path + "/share", grant, [404]);
  assert.equal(sql("select count(*) from credential_shares"), "0");
  console.log("Verified non-member grant denied");
  sql("insert into workspace_members (workspace_id,user_id,role) values (" +
    literal(a.ws) + "," + literal(b.user) + ",'viewer')");
  await b.call("workspaces/" + a.ws + "/audit", null, [403]);
  await b.call("workspaces/" + a.ws + "/audit", null, [403], a.ws);
  const member = (path, body, expected, method) => b.call(path, body, expected, a.ws, method);
  const oauth = {clientId: "test-client", clientSecret: marker, credentialType: "googleOAuth2"};
  await member("oauth/google/authorize", oauth, [403]);
  await a.call("oauth/google/authorize", {...oauth, workspaceId:b.ws}, [403]);
  const consent = await a.call("oauth/google/authorize", oauth);
  const state = new URL(consent.authorizationUrl).searchParams.get("state");
  assert.ok(state && !JSON.stringify(consent).includes(marker));
  await b.call("oauth/google/callback", {code:"fake",state}, [400]);
  await a.call("oauth/github/callback", {code:"fake",state}, [400]);
  await a.call("oauth/callback", {code:"fake",state:"invalid"}, [400]);
  const callback = { actor: a.user, workspace: a.ws, state, redirect: consent.callbackUrl };
  compose(["exec", "-T", "nodedrop", "bun", "-"],
    "const fixture = " + JSON.stringify(callback) + ";\n" + readFileSync(new URL("./oauth-callback.mjs", import.meta.url), "utf8"));
  console.log("PASS OAuth cross-process callback, single use and credential response filtering");
  console.log("PASS OAuth workspace, user, provider and invalid state rejection");
  const own = await b.call("workflows", fixture);
  const ownPath = "workflows/" + own.id;
  const local = await b.call("credentials", secret);
  const localPath = "credentials/" + local.id;
  await member("git/init", { workflowId: own.id }, [403]);
  await member("credentials", secret, [403]);
  await member("workflows", fixture, [403]);
  await member("nodes/set/execute", {}, [403]);
  await member("backup/export", {}, [403]);
  await member("backup/import", {}, [403]);
  await member(path, null, [404]);
  await a.call(path + "/share", grant, [201]);
  const metadata = await member(path);
  assert.ok(metadata.id === credential.id && !metadata.data);
  await member(path + "/access-token", null, [403]);
  await member(path + "/rotate", { data: secret.data }, [403]);
  await member(path, null, [403], "DELETE");
  console.log("Verified shared metadata and read-only role");
  sql("update workspace_members set role='member' where workspace_id=" + literal(a.ws) +
    " and user_id=" + literal(b.user));
  await member("variables", { key: "example", value: "foreign", scope: "LOCAL", workflowId: own.id }, [404]);
  await b.call("variables", { key: "example", value: "own" });
  await member("variables/bulk", { variables: [{ key: "example", value: "shared" }] });
  const preview = { inputData: { main: [{ json: {} }] }, parameters: {
    values: [{ keyValue: { key: "example", value: "$vars.example" } }],
  } };
  assert.equal((await member("nodes/set/execute", preview)).main[0].json.example, "shared");
  assert.equal((await b.call("nodes/set/execute", preview)).main[0].json.example, "own");
  console.log("Verified workspace variables in bulk writes and worker previews");
  await member(ownPath, { name: "Wrong workspace" }, [404], "PUT");
  await member(ownPath + "/duplicate", {}, [404]);
  await member(ownPath, null, [404], "DELETE");
  assert.equal((await b.call(ownPath)).name, fixture.name);
  assert.equal(sql("select count(*) from workflows"), "1");
  const edited = await member("workflows", fixture);
  const workflow = "workflows/" + edited.id;
  assert.equal(edited.workspaceId, a.ws);
  compose(["exec", "-T", "nodedrop", "bun", "-"], `
    import assert from "node:assert/strict";
    import { WorkflowTriggerHelper as nested } from "./src/nodes/WorkflowTrigger/WorkflowTriggerHelper";
    const [id, author, owner, workspace, other] = ${JSON.stringify([edited.id, b.user, a.user, a.ws, b.ws])};
    assert.equal((await nested.getWorkflowDetails(id, author, workspace))?.id, id);
    assert.ok(!await nested.getWorkflowDetails(id, owner, workspace));
    assert.ok(!await nested.getWorkflowDetails(id, author, other));
    const { TeamService: team } = await import("./src/services/TeamService");
    const { CredentialServiceDrizzle } = await import("./src/services/CredentialService.drizzle");
    const service = new CredentialServiceDrizzle();
    const [credential, personal] = ${JSON.stringify([local.id, own.id])};
    const primary = await team.createTeam({ name: "Primary", ownerId: author, workspaceId: other });
    const secondary = await team.createTeam({ name: "Secondary", ownerId: author, workspaceId: workspace });
    const denied = { statusCode: 404 };
    await assert.rejects(team.assignWorkflowToTeam(id, primary.id, author, other), denied);
    await assert.rejects(team.assignWorkflowToTeam(id, primary.id, author, workspace), denied);
    await assert.rejects(team.getTeamWorkflows(primary.id, author, workspace), denied);
    await assert.rejects(team.shareCredentialWithTeam(credential, secondary.id, author, workspace), denied);
    await assert.rejects(service.shareCredential(credential, author, workspace, owner), denied);
    await assert.rejects(service.shareCredential(credential, author, other, owner), denied);
    await team.assignWorkflowToTeam(personal, primary.id, author, other);
    assert.equal((await team.getTeamWorkflows(primary.id, author, other))[0].id, personal);
    await team.removeWorkflowFromTeam(personal, primary.id, author, other);
    await team.shareCredentialWithTeam(credential, primary.id, author, other);
    assert.equal((await team.getTeamCredentialShares(primary.id, author, other))[0].credential.id, credential);
    await team.unshareCredentialFromTeam(credential, primary.id, author, other);
    process.exit(0);`);
  console.log("PASS team workflow and credential operations confined to the active workspace");
  console.log("PASS nested execution requires workflow ownership in the active workspace");
  assert.equal((await member(workflow, { name: "Edited" }, [200], "PUT")).name, "Edited");
  const environments = workflow + "/environments";
  const dev = environments + "/DEVELOPMENT";
  const firstEnvironment = await member(environments, { environment: "DEVELOPMENT" });
  assert.equal(firstEnvironment.workflowId, edited.id);
  await b.call(environments, null, [404]);
  await a.call(environments, null, [404]);
  await b.call(dev + "/activate", {}, [404], b.ws, "PUT");
  await b.call(dev, null, [404], b.ws, "DELETE");
  assert.equal((await member(dev)).active, false);
  await member(environments, { environment: "STAGING" });
  await member(environments + "/compare?source=DEVELOPMENT&target=STAGING");
  const history = await member(dev + "/deployments");
  const deploymentId = history.deployments[0].id;
  await member(environments + "/STAGING/rollback", { deploymentId }, [404]);
  await member(dev + "/rollback", { deploymentId });
  await member(dev + "/activate", {}, [200], "PUT");
  assert.equal((await member(dev)).active, true);
  console.log("PASS environment ownership, scoped deployment history, rollback and activation");
  const actor = (user, payload, hold = false) => {
    // Socket.IO uses a session token. Only read the disposable fixture's token
    // inside its container and never include it in host output or arguments.
    const script = [
      'import { io } from "socket.io-client";',
      'import { db } from "./src/db/client";',
      'import { sessions } from "./src/db/schema/auth";',
      'import { eq } from "drizzle-orm";',
      'const row = await db.query.sessions.findFirst({where:eq(sessions.userId,' + JSON.stringify(user) + ')});',
      'const client = io("http://127.0.0.1:' + (hold ? "5681" : "5678") + '",{transports:["websocket"], auth:{token:row.token},reconnection:false});',
      'const answer = await client.timeout(6000).emitWithAck(...' + JSON.stringify(payload) + ');',
      ...(hold ? [
        'if (!answer.success) process.exit(1);',
        'client.once("disconnect", async reason => { await Bun.write("/tmp/role-check", reason); process.exit(0); });',
        'await Bun.write("/tmp/role-check","subscribed"); setTimeout(() => process.exit(1),20000);',
      ] : ['client.disconnect(); console.log("RESULT",answer.success); process.exit(0);']),
    ].join("\n");
    if (hold) return compose(["exec", "-d", "-T", "nodedrop", "bun", "-e", script]);
    return compose(["exec", "-T", "nodedrop", "bun", "-"], script).split("\n").at(-1);
  };
  const checkSocket = async expected => {
    for (let i = 0; i < 30; i++) {
      const state = compose(["exec", "-T", "nodedrop", "sh", "-c",
        "if test -f /tmp/role-check; then cat /tmp/role-check; fi"]);
      if (state === expected) return;
      await new Promise(resolve => setTimeout(resolve, 150));
    }
    assert.fail("Expected socket state " + expected);
  };
  const start = { workflowId: edited.id, triggerNodeId: "start" };
  const socketStart = ["start-workflow-execution", { ...start, workflowData: fixture }];
  const paused = "executions/paused?workflowId=" + edited.id;
  await member(paused);
  await a.call(paused, null, [404]);
  await b.call(paused, null, [404]);
  await a.call("executions", start, [422]);
  await a.call("executions", { ...start, nodeId: "start" }, [422]);
  assert.equal(actor(a.user, socketStart), "RESULT false");
  const invalid = { ...start, triggerNodeId: "absent" };
  await member("executions", invalid, [422]);
  assert.equal(actor(b.user, ["start-workflow-execution", { ...invalid, workflowData: fixture }]), "RESULT false");
  console.log("PASS REST and socket startup reject missing triggers");
  compose(["stop", "nodedrop-worker"]);
  const pending = await member("executions", start);
  const run = "executions/" + pending.executionId;
  assert.equal(pending.status, "queued");
  await member(run);
  await member(run + "/progress");
  await a.call(run, null, [404]);
  await a.call(run + "/progress", null, [404]);
  await a.call(run + "/subscribers", null, [404]);
  await a.call(run + "/status", null, [404]);
  await a.call(run + "/resume", { response: "test" }, [404]);
  await a.call(run + "/cancel", {}, [404]);
  await a.call(run + "/retry", {}, [404]);
  await a.call(run, null, [404], a.ws, "DELETE");
  const subscription = ["subscribe-execution", pending.executionId];
  assert.equal(actor(b.user, subscription), "RESULT true");
  assert.equal(actor(a.user, subscription), "RESULT false");
  const membership = "workspaces/" + a.ws + "/members/" + b.user;
  const setRole = role => a.call(membership, { role }, [200], a.ws, "PATCH");
  await member(membership, { role: "admin" }, [403], "PATCH");
  for (const role of ["OWNER", "owner", "unknown", ["viewer"]]) {
    await a.call(membership, { role }, [400], a.ws, "PATCH");
  }
  assert.equal((await setRole("VIEWER")).role, "VIEWER");
  assert.equal(actor(b.user, socketStart), "RESULT false");
  assert.equal((await member(dev)).active, true);
  await member(dev + "/deactivate", {}, [403], "PUT");
  await member(dev + "/rollback", { deploymentId }, [403]);
  await member(dev, null, [403], "DELETE");
  await member(environments, { environment: "PRODUCTION" }, [403]);
  await member("triggers/workflows/" + edited.id + "/triggers", {}, [403]);
  assert.equal((await member(dev)).active, true);
  assert.equal((await member(environments)).length, 2);
  console.log("PASS downgraded viewer retained reads and lost all environment writes");
  compose(["start", "nodedrop-worker"]);
  for (let i = 0; i < 80; i++) {
    if ((await member(run)).status === "ERROR") break;
    await new Promise(resolve => setTimeout(resolve, 350));
  }
  assert.equal((await member(run)).status, "ERROR");
  assert.equal(sql("select count(*) from node_executions where execution_id=" + literal(pending.executionId)), "0");
  const failedList = "executions/queue/failed";
  const failed = failedList + "/" + pending.executionId;
  await member(failed + "/retry", {}, [403]);
  await member(failed, null, [403], "DELETE");
  assert.equal((await setRole("member")).role, "MEMBER");
  for (let i = 0; i < 30 && !(await member(failedList)).total; i++) {
    await new Promise(resolve => setTimeout(resolve, 200));
  }
  const jobs = await member(failedList);
  assert.equal(jobs.total, 1);
  assert.equal(jobs.jobs[0].failedReason, "Workflow execution access revoked");
  assert.equal(jobs.jobs[0].attemptsMade, 1);
  assert.ok(Date.parse(jobs.jobs[0].finishedAt) >= Date.parse(jobs.jobs[0].timestamp));
  assert.equal((await a.call(failedList)).total, 0);
  assert.equal((await b.call(failedList)).total, 0);
  await a.call(failed + "/retry", {}, [404]);
  await a.call(failed, null, [404], a.ws, "DELETE");
  await b.call(failed + "/retry", {}, [404]);
  await b.call(failed, null, [404], b.ws, "DELETE");
  const retried = await member(failed + "/retry", {}, [201]);
  assert.equal(retried.retryOf, pending.executionId);
  assert.equal(retried.newExecutionId, retried.executionId);
  await member(failed + "/retry", {}, [409]);
  const child = "executions/" + retried.executionId;
  for (let i = 0; i < 50 && (await member(child)).status !== "SUCCESS"; i++) {
    await new Promise(resolve => setTimeout(resolve, 200));
  }
  assert.equal((await member(child)).status, "SUCCESS");
  assert.equal((await member(child + "/progress")).completedNodes, 1);
  await member(failed, null, [200], "DELETE");
  await member(failed, null, [404], "DELETE");
  assert.equal((await member(failedList)).total, 0);
  assert.equal((await member(run)).status, "ERROR");
  await member(child, null, [200], "DELETE");
  await member(run, null, [200], "DELETE");
  console.log("Verified bounded failed-job list, sanitized error, retry deduplication and dismissal with retained history");
  console.log("Verified private execution reads, socket permissions and revocation before worker dispatch");
  // A member can manage a repository only for a workflow they own here.
  const gitId = { workflowId: edited.id };
  await member("git/init", { workflowId: own.id }, [404]);
  await a.call("git/init", gitId, [404]);
  await member("git/init", gitId, [201]);
  const info = await member("git/info/" + edited.id);
  assert.equal(info.workflowId, edited.id);
  assert.equal(info.connected, false);
  await b.call("git/info/" + edited.id, null, [404]);
  await b.call("git/diff", { ...gitId, filePath: "workflow.json" }, [404]);
  await a.call("git/history/" + edited.id, null, [404]);
  await member("git/connect", { ...gitId, credentialId: local.id, repositoryUrl: "https://example.invalid/repo.git" }, [404]);
  sql("update credentials set type='githubPAT' where id=" + literal(local.id));
  const options = await b.call("git/credentials");
  assert.ok(options.some(row => row.id === local.id) && !JSON.stringify(options).includes(marker));
  assert.ok(options.every(row => !("data" in row)));
  assert.equal((await member("git/credentials")).length, 0);
  sql("update credentials set type='httpBasicAuth' where id=" + literal(local.id));
  console.log("Verified Git repository ownership, membership, read-only roles and workspace credential selection");
  const session = await member("ai/sessions", { workflowId: edited.id, title: "Synthetic chat" });
  assert.ok(session.id);
  const messages = "ai/sessions/" + session.id + "/messages";
  assert.deepEqual(await member(messages), []);
  await b.call(messages, null, [404]);
  await a.call(messages, null, [404]);
  await b.call("ai/sessions/" + session.id, null, [404], b.ws, "DELETE");
  await member("ai/sessions", { workflowId: own.id }, [404]);
  await member("ai/settings", { credentialId: local.id }, [404], "PUT");
  assert.equal((await member("ai/sessions?workflowId=" + edited.id)).length, 1);
  await member("ai/sessions/" + session.id, null, [200], "DELETE");
  await member(messages, null, [404]);
  console.log("Verified private AI conversations and workspace-restricted AI key selection");
  const copy = await member(workflow + "/duplicate", {});
  assert.equal(copy.workspaceId, a.ws);
  await member("workflows/" + copy.id, null, [200], "DELETE");
  await member(workflow, null, [200], "DELETE");
  await member("backup/export", {}, [403]);
  await member("backup/import", {}, [403]);
  console.log("Verified same-user workspace selection for create, edit, duplicate and delete");
  await member(localPath, null, [404]);
  await member(localPath, { name: "Wrong workspace" }, [404], "PUT");
  await member(localPath, null, [404], "DELETE");
  await member(path + "/share", { userId: a.user }, [404]);
  await member(path, { name: "Unauthorized" }, [404], "PUT");
  await member(path, null, [404], "DELETE");
  for (const endpoint of ["credentials", "credentials/shared-with-me"]) {
    const rows = await member(endpoint);
    assert.deepEqual(rows.map(row => row.id), [credential.id]);
    assert.ok(!JSON.stringify(rows).includes(marker));
    assert.ok(!(await b.call(endpoint)).some(row => row.id === credential.id));
  }
  assert.equal((await b.call(localPath)).name, secret.name);
  await a.call(path + "/share/" + b.user, null, [200], a.ws, "DELETE");
  await member(path, null, [404]);
  assert.equal((await member("credentials")).length, 0);
  assert.equal(sql("select count(*) from credential_shares"), "0");
  await a.call(path + "/share", grant, [201]);
  assert.equal(sql("select count(*) from credential_shares"), "1");
  const watched = await member("workflows", fixture);
  const watchedRun = await member("executions", { workflowId: watched.id, triggerNodeId: "start" });
  const stream = ["subscribe-execution", watchedRun.executionId];
  // A subscriber on a second API must be disconnected by the first API.
  compose(["exec", "-d", "-T", "-e", "PORT=5681", "nodedrop", "bun", "src/index.ts"]);
  compose(["exec", "-T", "nodedrop", "curl", "--retry", "25", "--retry-delay", "1",
    "--retry-connrefused", "-fsS", "http://127.0.0.1:5681/health"]);
  actor(b.user, stream, true);
  await checkSocket("subscribed");
  await a.call(membership, null, [200], a.ws, "DELETE");
  await checkSocket("io server disconnect");
  assert.equal(sql("select count(*) from credential_shares"), "0");
  assert.equal(actor(b.user, stream), "RESULT false");
  await member("executions/" + watchedRun.executionId, null, [403, 404]);
  assert.equal((await b.call(ownPath)).id, own.id);
  console.log("PASS cross-replica membership removal disconnected the subscribed socket and denied resubscription");
  const journal = "workspaces/" + a.ws + "/audit";
  const recent = await a.call(journal);
  assert.ok(recent.some(e => e.action === "member.remove" && e.resource_id === b.user));
  assert.ok(recent.some(e => e.action === "member.role.VIEWER"));
  assert.ok(recent.some(e => e.action === "credential.read" && e.resource_id === credential.id));
  assert.ok(recent.some(e => e.action.startsWith("workflows.POST")));
  assert.ok(recent.some(e => e.action.startsWith("executions.POST")));
  assert.ok(!JSON.stringify(recent).includes(marker));
  assert.ok(!(await b.call("workspaces/" + b.ws + "/audit")).some(e => e.resource_id === credential.id));
  sql("insert into workspace_audit(workspace_id,actor_id,action,created_at) values (" +
    literal(a.ws) + "," + literal(a.user) + ",'expired',now()-interval '91 days')");
  assert.ok(!(await a.call(journal)).some(e => e.action === "expired"));
  compose(["exec", "-T", "nodedrop", "bun", "-e",
    "import {expireAudit} from './src/services/WorkspaceAudit'; await expireAudit(); process.exit(0)"]);
  assert.equal(sql("select count(*) from workspace_audit where action='expired'"), "0");
  console.log("PASS audit access, tenant boundaries, safe metadata and retention");
  const backup = await a.call("backup/export", {});
  assert.ok(!JSON.stringify(backup).includes(marker));
  assert.ok(!compose(["logs", "--no-color", "nodedrop", "nodedrop-worker"]).includes(marker), "Credential in application logs");
  console.log("PASS isolated workflows, shared credentials, revocation, backup and three workspace roles");
}
