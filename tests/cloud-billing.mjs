// Executed inside the disposable cloud smoke container with a real Postgres database.
// Use the installed Stripe SDK to sign and verify events, with no network or payment method.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { db } from "./src/db/client";
import { workspaces } from "./src/db/schema/workspace";
import { billingConfig, prices } from "./src/cloud/stripe";
import { reserveCloudRun } from "./src/cloud/quota";
import { workspaceBillingRequest, handleStripeWebhook } from "./src/cloud/billing";

const [workspace, other] = await db.select().from(workspaces).limit(2);
const owner = { id: workspace.ownerId, email: "billing@example.test" };
const origin = "https://" + workspace.slug + ".nodedrop.test";
const cfg = billingConfig({
  STRIPE_MODE: "test", STRIPE_SECRET_KEY: "sk_test_" + randomUUID(), STRIPE_WEBHOOK_SECRET: "whsec_" + randomUUID(),
  STRIPE_ACCOUNT_ID: "acct_fixture", STRIPE_PORTAL_CONFIGURATION_ID: "bpc_test",
});
const { stripe } = cfg;
const customer = "cus_" + randomUUID();
let subscriptions = [], created = 0, customers = 0, expired = 0;
const sessions = new Map();
const price = interval => ({
  id: "price_" + interval, lookup_key: prices[interval].lookup, currency: "usd", type: "recurring",
  recurring: { interval, interval_count: 1, usage_type: "licensed" }, unit_amount: prices[interval].cents, livemode: false,
});
stripe.accounts.retrieveCurrent = async () => ({ id: cfg.account, country: "GB" });
stripe.customers.create = async data => {
  assert.equal(data.metadata.workspaceId, workspace.id);
  customers++;
  return { id: customer };
};
stripe.subscriptions.list = async params => {
  assert.equal(params.customer, customer);
  return { data: subscriptions, has_more: false };
};
stripe.prices.list = async ({ lookup_keys }) => ({
  data: [price(lookup_keys[0] === prices.month.lookup ? "month" : "year")],
});
stripe.checkout.sessions.create = async data => {
  assert.equal(data.customer, customer);
  assert.equal(data.success_url, origin + "/billing?checkout=success");
  assert.equal(data.subscription_data.metadata.workspaceId, workspace.id);
  assert.equal(data.mode, "subscription");
  const id = "cs_" + (++created);
  const session = { id, url: "https://checkout.stripe.com/" + id, status: "open", metadata: data.metadata };
  sessions.set(id, session);
  return session;
};
stripe.checkout.sessions.list = async () => ({ data: [...sessions.values()].filter(s => s.status === "open") });
stripe.checkout.sessions.retrieve = async id => sessions.get(id);
stripe.checkout.sessions.expire = async id => { sessions.get(id).status = "expired"; expired++ };
stripe.billingPortal.sessions.create = async data => {
  assert.equal(data.customer, customer);
  assert.equal(data.configuration, cfg.portal);
  assert.equal(data.return_url, origin + "/billing");
  return { url: "https://billing.stripe.com/session" };
};

const response = () => ({
  status(code) { this.code = code; return this },
  sendStatus(code) { this.code = code; return this },
  json(body) { this.body = body; return this },
});
const call = (path, user = owner) => workspaceBillingRequest(
  { path: "/api/billing" + path, method: path ? "POST" : "GET" }, response(), workspace.id, user, origin, cfg);
const webhook = async (type, invalid = false) => {
  const payload = JSON.stringify({ type, livemode: false, data: { object: { customer } } });
  const signature = await stripe.webhooks.generateTestHeaderStringAsync({ payload, secret: cfg.secret });
  const result = await handleStripeWebhook({
    body: Buffer.from(payload + (invalid ? " " : "")), get: () => signature,
  }, response(), cfg);
  return result.code;
};
const record = async id => (await db.select().from(workspaces).where(eq(workspaces.id, id)))[0];
assert.equal((await call("/checkout/month", { ...owner, id: other.ownerId })).code, 403);
assert.equal((await call("/checkout/day")).code, 404);
cfg.checkoutEnabled = false;
assert.equal((await call("")).body.checkoutEnabled, false);
for (const interval of ["month", "year"]) assert.equal((await call("/checkout/" + interval)).code, 503);
assert.equal(customers, 0);
assert.equal(created, 0);
cfg.checkoutEnabled = true;
assert.equal((await call("")).body.checkoutEnabled, true);
const [a, b] = await Promise.all([call("/checkout/month"), call("/checkout/month")]);
assert.equal(a.code, 200);
assert.equal(a.body.url, b.body.url);
assert.equal(customers, 1);
assert.equal(created, 1);
assert.equal((await call("/checkout/year")).code, 200);
assert.equal(expired, 1);
assert.equal(sessions.get("cs_2").metadata.price, "price_year");
const sub = { id: "sub_current", status: "active", metadata: { workspaceId: workspace.id },
  items: { data: [{ price: price("year"), quantity: 1, current_period_end: 2000000000 }] } };
subscriptions = [sub];
assert.equal(await webhook("checkout.session.completed", true), 400);
assert.equal((await call("")).body.plan, "free");
assert.equal(await webhook("checkout.session.completed"), 204);
assert.equal((await record(workspace.id)).maxWorkflows, 50);
assert.equal((await record(other.id)).plan, "free");
assert.equal((await call("/checkout/year")).code, 409);
cfg.checkoutEnabled = false;
assert.equal((await call("/portal")).code, 200);
sub.status = "past_due";
assert.equal(await webhook("invoice.payment_failed"), 204);
assert.equal((await record(workspace.id)).plan, "free");
cfg.checkoutEnabled = true;
assert.equal((await call("/checkout/month")).code, 409);
sub.status = "active";
sub.cancel_at_period_end = true;
assert.equal(await webhook("invoice.paid"), 204);
assert.equal((await call("")).body.plan, "pro");
assert.ok((await call("")).body.cancelAt);
sub.status = "canceled";
assert.equal(await webhook("customer.subscription.deleted"), 204);
assert.equal(await webhook("invoice.paid"), 204);
assert.equal((await record(workspace.id)).plan, "free");
assert.equal((await record(workspace.id)).maxWorkflows, 5);
assert.equal((await call("")).body.subscribed, false);
await db.update(workspaces).set({ currentMonthExecutions: 999, usageResetAt: new Date() })
  .where(eq(workspaces.id, workspace.id));
await assert.rejects(() => reserveCloudRun(workspace.id, other.ownerId));
const attempts = await Promise.allSettled([reserveCloudRun(workspace.id, owner.id), reserveCloudRun(workspace.id, owner.id)]);
assert.equal(attempts.filter(a => a.status === "fulfilled").length, 1);
assert.equal((await record(workspace.id)).currentMonthExecutions, 1000);
await db.update(workspaces).set({ usageResetAt: new Date(0) }).where(eq(workspaces.id, workspace.id));
await reserveCloudRun(workspace.id, owner.id);
assert.equal((await record(workspace.id)).currentMonthExecutions, 1);
// The API and worker share this queue. Two competing retries must consume
// only one slot and a rejected submission must not consume another.
const { ExecutionQueueService } = await import("./src/services/execution/ExecutionQueueService");
const { workflows } = await import("./src/db/schema/workflows");
const { executions } = await import("./src/db/schema/executions");
const workflowId = randomUUID();
const source = randomUUID();
const nodes = [{ id: "start", type: "manual-trigger", name: "Start", parameters: {} }];
await db.insert(workflows).values({ id: workflowId, name: "Retry fixture", userId: owner.id, workspaceId: workspace.id, nodes });
await db.insert(executions).values({ id: source, workflowId, workspaceId: workspace.id, status: "ERROR" });
const queue = ExecutionQueueService.getInstance();
await queue.initialize();
const params = { workflowId, userId: owner.id, triggerNodeId: "start", nodes, connections: [],
  options: { workspaceId: workspace.id, retryOf: source, saveToDatabase: true } };
const retries = await Promise.allSettled([queue.createExecutionJob(params), queue.createExecutionJob(params)]);
assert.equal(retries.filter(r => r.status === "fulfilled").length, 1);
assert.match(retries.find(r => r.status === "rejected").reason.message, /retry already exists/);
assert.equal((await record(workspace.id)).currentMonthExecutions, 2);
const workerQueue = queue.getQueue();
const originalAdd = workerQueue.add;
try {
  workerQueue.add = async () => { throw new Error("Synthetic enqueue rejection"); };
  await assert.rejects(queue.createExecutionJob({ ...params, options: { workspaceId: workspace.id } }), /Synthetic enqueue rejection/);
} finally {
  workerQueue.add = originalAdd;
}
assert.equal((await record(workspace.id)).currentMonthExecutions, 2);
console.log("PASS billing and retry quota");

process.exit(0);
