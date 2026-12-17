// Run against the disposable stack created by tests/production-smoke.mjs --cloud.
import { randomBytes } from "node:crypto";
import { io } from "socket.io-client";
import { request } from "node:http";
import assert from "node:assert/strict";

export async function verifyCloud(port, readCode, sql, pem) {
  const root = "nodedrop.test";
  const central = "cloud." + root;
  const secret = () => randomBytes(15).toString("hex");
  const call = (host, path, options = {}) => new Promise((resolve, reject) => {
    const { cookie, form, json, origin, workspace } = options;
    const body = form ? new URLSearchParams(form).toString() : json ? JSON.stringify(json) : null;
    const req = request({
      hostname: "127.0.0.1", port, path, method: body ? "POST" : "GET",
      headers: { host, ...(cookie ? { cookie } : {}), ...(workspace ? { "x-workspace-id": workspace } : {}),
        ...(body ? { origin: "https://" + (origin || host),
          "content-type": form ? "application/x-www-form-urlencoded" : "application/json",
          "content-length": Buffer.byteLength(body) } : {}) },
    }, res => {
      let text = "";
      res.on("data", chunk => text += chunk);
      res.on("end", () => {
        const cookies = res.headers["set-cookie"] ?? [];
        const session = cookies.find(c => c.startsWith("__Host-nd_cloud.session_token="));
        if (session) {
          assert.ok(!/;\s*domain=/i.test(session));
          assert.ok(/;\s*secure/i.test(session) && /;\s*httponly/i.test(session) && /;\s*path=\/;/i.test(session));
        }
        const grant = cookies.find(c => c.startsWith("__Host-nd_signup="));
        if (grant) assert.ok(!/;\s*domain=/i.test(grant) && /;\s*secure/i.test(grant) && /;\s*httponly/i.test(grant));
        resolve({ status: res.statusCode, cooldown: Number(res.headers["x-retry-after"]), grant: grant?.split(";")[0], location: res.headers.location,
          cookie: session?.split(";")[0], text, cache: res.headers["cache-control"] });
      });
    });
    req.on("error", reject);
    req.end(body);
  });
  const send = email => call(central, "/api/auth/registration/send-code", { json: { email } });
  const verify = (email, code) => call(central, "/api/auth/registration/verify-code", { json: { email, code } });
  const requestCode = async email => {
    const sent = await send(email);
    assert.equal(sent.status, 200, "send code");
    assert.equal(sent.cookie, undefined);
    const code = await readCode(email);
    assert.ok(/^\d{6}$/.test(code));
    assert.ok(!sent.text.includes(code));
    return code;
  };
  const getGrant = async email => {
    const code = await requestCode(email);
    const response = await verify(email, code);
    assert.equal(response.status, 200, "verify code");
    assert.ok(response.grant && !response.cookie);
    return response.grant;
  };
  const credentials = () => ({ name: "Team Owner", email: secret() + "@example.test", password: secret() + "A!2" });
  const register = (user, workspaceSlug, cookie) => call(central, "/api/auth/sign-up/email",
    { cookie, json: { ...user, workspaceSlug } });
  async function signup(name, slug) {
    const user = { ...credentials(), name };
    const grant = await getGrant(user.email);
    const reply = await register(user, slug, grant);
    assert.equal(reply.status, 200, "signup");
    assert.equal(JSON.parse(reply.text).user.emailVerified, true);
    assert.equal((await register(user, slug, grant)).status, 403, "proof cannot be reused");
    assert.equal(JSON.parse(reply.text).user.role, "user", "public signup is never platform admin");
    assert.ok(reply.cookie, "host-only session expected");
    return reply.cookie;
  }
  async function open(cookie, target = "") {
    const reply = await call(central, "/cloud/open" + target, { cookie });
    assert.equal(reply.status, 200, "open");
    assert.match(reply.cache, /no-store/);
    const host = reply.text.match(/action="https:\/\/([a-z0-9.-]+)\/cloud\/accept"/)?.[1];
    const ticket = reply.text.match(/name="ticket" value="([\w-]+)"/)?.[1];
    assert.ok(host && ticket && !reply.text.includes(cookie.split("=")[1]));
    return { host, ticket };
  }
  const accept = (grant, origin = central) => call(grant.host, "/cloud/accept", { origin, form: { ticket: grant.ticket } });
  assert.equal((await send("failed-" + secret() + "@example.test")).status, 503);
  assert.equal((await send("blocked-" + secret() + "@example.test")).status, 503);
  const challenge = credentials();
  assert.equal((await register(challenge, "first")).status, 403);
  assert.equal((await register(challenge, undefined)).status, 400);
  assert.equal((await call(central, "/api/auth/registration/send-code", { origin: "other." + root, json: { email: challenge.email } })).status, 403);
  const code = await requestCode(challenge.email);
  assert.equal((await send(challenge.email)).status, 429);
  const wrong = code === "000000" ? "000001" : "000000";
  for (let i=0; i<5; i++) assert.equal((await verify(challenge.email, wrong)).status, 400);
  assert.equal((await verify(challenge.email, code)).status, 400, "attempt limit");
  const expired = credentials();
  const stale = await requestCode(expired.email);
  sql("update verifications set expires_at=now()-interval '1 minute' where id like 'nd-code:%'");
  assert.equal((await verify(expired.email, stale)).status, 400, "expired code");
  const other = credentials(), single = await requestCode(other.email);
  const attempts = await Promise.all([verify(other.email, single), verify(other.email, single)]);
  assert.deepEqual(attempts.map(r => r.status).sort(), [200,400], "code is single use");
  const proof = attempts.find(r => r.status === 200).grant;
  assert.equal((await register(challenge, "first", proof)).status, 403, "email binding");
  sql("update verifications set expires_at=now()-interval '1 minute' where id like 'nd-verified:%'");
  assert.equal((await register(other, "first", proof)).status, 403, "expired proof");
  assert.equal(sql("select count(*) from users"), "0");
  assert.equal(sql("select count(*) from workspaces"), "0");
  console.log("PASS email verification, delivery failures, cooldown, attempt limit, single use, binding and expiry");
  const a = await signup("Nauman Example", "nauman");
  const b = await signup("Nauman Two", "nauman-two");
  const x = await open(a), y = await open(b);
  assert.match(x.host, /^nauman(-[a-f0-9]{10})?\.nodedrop\.test$/);
  assert.notEqual(x.host, y.host);
  assert.equal((await accept(x, y.host)).status, 403);
  assert.equal((await accept({ ...x, host: y.host })).status, 410);
  const first = await accept(x);
  assert.equal(first.status, 303, "handoff");
  assert.equal(first.location, "/workflows");
  assert.ok(first.cookie);
  assert.equal((await accept(x)).status, 410);
  console.log("PASS verified account creation, duplicate profile names, origin, destination and single-use handoff");

  const workspaces = await call(x.host, "/api/workspaces", first);
  assert.equal(workspaces.status, 200);
  const list = JSON.parse(workspaces.text).data;
  assert.equal(list.length, 1);
  assert.equal(list[0].userRole, "OWNER");
  assert.equal(list[0].slug + "." + root, x.host);
  assert.equal((await call(x.host, "/api/workflows", first)).status, 200);
  assert.equal((await call(x.host, "/api/workflows", { ...first, workspace: "mismatch" })).status, 403);
  assert.equal((await call(y.host, "/api/workflows", first)).status, 403);
  assert.equal((await call(central, "/cloud/open?workspace=" + y.host.split(".")[0], { cookie: a })).status, 403);
  assert.equal((await call("demo." + root, "/login")).status, 404);
  assert.equal((await call("other.test", "/login")).status, 404);
  assert.equal((await call(x.host, "/api/auth/sign-up/email", { json: {} })).status, 404);
  const identity = await call(x.host, "/api/auth/get-session", first);
  const token = JSON.parse(identity.text).session.token;
  async function connect(host, origin) {
    const client = io("http://127.0.0.1:" + port, {
      auth: { token }, transports: ["websocket"], forceNew: true, reconnection: false, timeout: 5000,
      extraHeaders: { Host: host, Origin: "https://" + origin, Cookie: first.cookie },
    });
    try {
      return await new Promise(resolve => {
        client.once("connect", () => resolve(true));
        client.once("connect_error", () => resolve(false));
      });
    } finally { client.close(); }
  }
  assert.equal(await connect(x.host, x.host), true, "member socket");
  assert.equal(await connect(x.host, y.host), false, "cross-origin socket");
  assert.equal(await connect(y.host, y.host), false, "non-member socket");
  const extra = await call(x.host, "/api/workspaces", { ...first, json: { name: "One too many" } });
  assert.equal(extra.status, 403, "Free workspace limit");
  console.log("PASS socket workspace and origin checks, Free plan limit");
  const inactive = await call(x.host, "/api/billing", first);
  assert.equal(inactive.status, 200);
  assert.equal(JSON.parse(inactive.text).enabled, false);
  assert.equal((await call(x.host, "/api/billing/checkout/month", { ...first, json: {} })).status, 503);
  assert.equal((await call(x.host, "/api/billing/checkout/month", { ...first, json: {}, origin: y.host })).status, 403);
  assert.equal((await call(central, "/api/billing", { cookie: a })).status, 404);
  assert.equal((await call(central, "/api/billing/webhook", { json: {} })).status, 503);
  const denied = await call(x.host, "/workflows/abc?x=1");
  assert.equal(denied.status, 303);
  const target = new URL(denied.location);
  assert.equal(target.host, central);
  const deep = await accept(await open(a, target.search));
  assert.equal(deep.location, "/workflows/abc?x=1");
  assert.equal((await accept(await open(a, "?path=%2F%2Fexample.com"))).location, "/workflows");
  console.log("PASS workspace ownership, isolation, reserved names, direct links and redirect validation");

  const reserved = await open(await signup("Demo Customer", "demo-customer"));
  assert.equal(reserved.host, "demo-customer.nodedrop.test");
  assert.equal((await call(x.host, "/api/auth/registration/send-code", { cookie: first.cookie, json: { email: challenge.email } })).status, 404);
  const lookup = "/api/auth/workspace-availability?slug=";
  const available = async slug => {
    const response = await call(central, lookup + encodeURIComponent(slug));
    assert.equal(response.status, 200);
    assert.match(response.cache, /no-store/);
    return JSON.parse(response.text).available;
  };
  assert.equal((await call(x.host, lookup + "garden", first)).status, 404);
  for (const slug of ["demo", "docs", "cloud", "auth", "updates", "name.", "-test", "xn--test", "nauman"]) {
    assert.equal(await available(slug), false);
  }
  assert.equal(await available("garden-studio"), true);
  const candidates = [credentials(), credentials()];
  const grants = await Promise.all(candidates.map(user => getGrant(user.email)));
  assert.equal((await register(candidates[0], "cloud", grants[0])).status, 400);
  // Three registrations already filled Better Auth’s ten-second burst window.
  await new Promise(resolve => setTimeout(resolve, 10_100));
  const claim = () => Promise.all(candidates.map((user, i) => register(user, "garden-studio", grants[i])));
  let race = await claim();
  // The host and the container may have slightly different timers. Retry
  // only if both requests were throttled before either claimed the address.
  if (race.every(r => r.status === 429)) {
    const seconds = Math.max(...race.map(r => r.cooldown));
    assert.ok(Number.isInteger(seconds) && seconds >= 1 && seconds <= 10);
    await new Promise(resolve => setTimeout(resolve, seconds * 1000 + 500));
    race = await claim();
  }
  assert.deepEqual(race.map(r => r.status).sort(), [200, 409], "one winner per address");
  const winner = race.find(r => r.status === 200);
  assert.equal(JSON.parse(winner.text).user.role, "user");
  assert.equal((await open(winner.cookie)).host, "garden-studio." + root);
  assert.equal(await available("garden-studio"), false);
  const retry = race.findIndex(r => r.status === 409);
  assert.ok(!race[retry].cookie, "rolled-back signup must not set a session cookie");
  assert.equal(JSON.parse(race[retry].text).code, "WORKSPACE_ADDRESS_TAKEN");
  const alternate = await register(candidates[retry], "garden-studio-2", grants[retry]);
  assert.equal(alternate.status, 200, "address conflict must not consume the email");
  assert.equal((await open(alternate.cookie)).host, "garden-studio-2." + root);
  console.log("PASS chosen workspace, availability, concurrent signups, safe retry and user role");
  const { switchWorkspace } = await import("./browser/switch.mjs");
  const source = x.host.split(".")[0], secondSlug = y.host.split(".")[0];
  for (const slug of [source,secondSlug]) assert.match(slug,/^[a-z0-9-]+$/);
  sql(`INSERT INTO workspace_members(workspace_id,user_id,role)
    SELECT b.id,a.owner_id,'member' FROM workspaces a,workspaces b WHERE a.slug='${source}' AND b.slug='${secondSlug}';
    UPDATE workspaces SET name='Switch fixture' WHERE slug='${secondSlug}'`);
  await switchWorkspace({port,pem,central,session:a,from:x.host,to:y.host});
  const outstanding = await open(a);
  const signout = await call(x.host, "/api/auth/sign-out", { cookie: first.cookie, json: {} });
  assert.equal(signout.status, 200, "logout");
  assert.equal((await accept(outstanding)).status, 403);
  assert.equal((await call(central, "/cloud/open", { cookie: a })).location, "/login");
  assert.equal((await call(x.host, "/api/workflows", first)).status, 401);
  console.log("PASS reserved slug allocation, revoked tickets, central and workspace logout");
}
