import type { Request, Response } from "express";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { WORKSPACE_PLANS } from "@nodedrop/types";
import { db } from "../db/client";
import { workspaces, workspaceBilling as billing } from "../db/schema/workspace";
import { assertAccount, billingConfig, events, isProPrice, prices, subscriptionState, type Billing } from "./stripe";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Customer = typeof billing.$inferSelect;
const config = billingConfig();
const amounts = { month: prices.month.cents, year: prices.year.cents };

async function lockedWorkspace(tx: Tx, id: string) {
  const [workspace] = await tx.select({ id: workspaces.id, owner: workspaces.ownerId, plan: workspaces.plan })
    .from(workspaces).where(eq(workspaces.id, id)).for("update");
  return workspace;
}

// Refresh from Stripe inside the same workspace lock used by Checkout. Replayed
// and out-of-order events cannot overwrite a more recent subscription state.
async function reconcile(tx: Tx, row: Customer, cfg: Billing) {
  const { data, has_more } = await cfg.stripe.subscriptions.list({
    customer: row.customerId, status: "all", limit: 100,
  });
  const current = data.filter(s => !["canceled", "incomplete_expired"].includes(s.status));
  const states = current.map(s => subscriptionState(s, row.workspaceId));
  if (has_more || states.some(s => s === null) || current.length > 1) {
    throw new Error("Unrecognized subscription for workspace");
  }
  const state = states[0];
  const plan = state?.paid ? "pro" : "free";
  const { maxMembers, maxCredentials, maxWorkflows, maxExecutionsPerMonth } = WORKSPACE_PLANS[plan];
  const updatedAt = new Date();
  const next = {
    subscriptionId: state?.subscriptionId ?? null, interval: state?.interval ?? null,
    periodEnd: state?.periodEnd ?? null, cancelAt: state?.cancelAt ?? null,
    status: state?.status ?? (row.subscriptionId ? "canceled" : row.status),
    checkoutId: state ? null : row.checkoutId, updatedAt,
  };
  if (next.checkoutId) {
    const session = await cfg.stripe.checkout.sessions.retrieve(next.checkoutId);
    if (session.status === "expired") next.checkoutId = null;
    // A completed checkout may become visible before its subscription.
    if (session.status === "complete") {
      const sub = typeof session.subscription === "string" ? session.subscription : session.subscription?.id;
      if (!data.some(s => s.id === sub)) throw new Error("Subscription pending");
      next.checkoutId = null;
    }
  }
  await tx.update(billing).set(next).where(eq(billing.workspaceId, row.workspaceId));
  await tx.update(workspaces).set({ plan, maxMembers, maxCredentials, maxWorkflows, maxExecutionsPerMonth, updatedAt })
    .where(eq(workspaces.id, row.workspaceId));
  return { ...row, ...next };
}

export async function handleStripeWebhook(req: Request, res: Response, cfg = config) {
  if (!cfg) return res.sendStatus(503);
  const signature = req.get("stripe-signature");
  if (!signature || !Buffer.isBuffer(req.body)) return res.sendStatus(400);
  let event;
  try {
    event = await cfg.stripe.webhooks.constructEventAsync(req.body, signature, cfg.secret);
  } catch {
    return res.sendStatus(400);
  }
  if (event.livemode !== cfg.live || event.account && event.account !== cfg.account) return res.sendStatus(400);
  if (!events.some(type => type === event.type)) return res.sendStatus(204);
  const object = event.data.object;
  const customer = "customer" in object ? object.customer : null;
  if (typeof customer !== "string") return res.sendStatus(400);
  try {
    await db.transaction(async tx => {
      const [row] = await tx.select().from(billing).where(eq(billing.customerId, customer));
      if (!row || !await lockedWorkspace(tx, row.workspaceId)) return;
      const [current] = await tx.select().from(billing).where(eq(billing.customerId, customer));
      if (current) await reconcile(tx, current, cfg);
    });
    return res.sendStatus(204);
  } catch {
    // Stripe retries failed deliveries. Never log the webhook payload or Checkout URL.
    return res.sendStatus(503);
  }
}

export async function workspaceBillingRequest(
  req: Request, res: Response, id: string, user: { id: string; email: string }, origin: string, cfg = config,
) {
  const read = req.method === "GET" && req.path === "/api/billing";
  const portal = req.path === "/api/billing/portal";
  const interval = req.path === "/api/billing/checkout/month" ? "month" :
    req.path === "/api/billing/checkout/year" ? "year" : null;
  if (!read && (req.method !== "POST" || !(interval || portal))) return res.sendStatus(404);
  try {
    const result = await db.transaction(async tx => {
      const workspace = await lockedWorkspace(tx, id);
      if (workspace?.owner !== user.id) return { code: 403 };
      let [row] = await tx.select().from(billing).where(eq(billing.workspaceId, id));
      if (read) return { code: 200, plan: workspace.plan, amounts, enabled: !!cfg, test: !!cfg && !cfg.live,
        checkoutEnabled: !!cfg?.checkoutEnabled && workspace.plan !== "enterprise",
        customer: !!row, subscribed: !!row?.subscriptionId, status: row?.status, interval: row?.interval,
        periodEnd: row?.periodEnd, cancelAt: row?.cancelAt };
      if (!cfg || (!portal && !cfg.checkoutEnabled) || workspace.plan === "enterprise") return { code: 503 };
      await assertAccount(cfg);
      const { stripe } = cfg;
      const back = origin + "/billing";
      if (portal) {
        if (!row) return { code: 409 };
        const session = await stripe.billingPortal.sessions.create({
          customer: row.customerId, configuration: cfg.portal, return_url: back,
        });
        return { code: 200, url: session.url };
      }
      if (!interval) return { code: 400 };
      if (!row) {
        if (workspace.plan !== "free") return { code: 409 };
        const customer = await stripe.customers.create({ email: user.email, metadata: { workspaceId: id } },
          { idempotencyKey: "nodedrop-customer-" + id });
        [row] = await tx.insert(billing).values({ workspaceId: id, customerId: customer.id }).returning();
      }
      row = await reconcile(tx, row, cfg);
      if (row.subscriptionId) return { code: 409 };
      const { data } = await stripe.prices.list({ lookup_keys: [prices[interval].lookup], active: true });
      const price = data[0];
      if (data.length !== 1 || !isProPrice(price, interval) || price.livemode !== cfg.live) return { code: 503 };
      // Also recover a session if Stripe succeeded but the database commit was interrupted.
      const open = await stripe.checkout.sessions.list({ customer: row.customerId, status: "open", limit: 2 });
      if (open.has_more || open.data.length > 1) return { code: 409 };
      const previous = open.data[0];
      if (row.checkoutId && previous?.id !== row.checkoutId) return { code: 409 };
      if (previous) {
        if (previous.metadata?.workspaceId !== id) return { code: 409 };
        if (previous.status === "open" && previous.metadata?.price === price.id && previous.url) {
          await tx.update(billing).set({ checkoutId: previous.id }).where(eq(billing.workspaceId, id));
          return { code: 200, url: previous.url };
        }
        // Switching intervals invalidates the first link before creating another one.
        if (previous.status !== "open") return { code: 409 };
        await stripe.checkout.sessions.expire(previous.id);
      }
      const checkout = await stripe.checkout.sessions.create({
        mode: "subscription", customer: row.customerId, client_reference_id: id,
        line_items: [{ price: price.id, quantity: 1 }],
        metadata: { workspaceId: id, price: price.id }, subscription_data: { metadata: { workspaceId: id } },
        success_url: back + "?checkout=success", cancel_url: back + "?checkout=cancelled",
      }, { idempotencyKey: "nodedrop-checkout-" + randomUUID() });
      await tx.update(billing).set({ checkoutId: checkout.id }).where(eq(billing.workspaceId, id));
      return { code: 200, url: checkout.url };
    });
    const { code, ...body } = result;
    return res.status(code).json(body);
  } catch {
    return res.sendStatus(503);
  }
}
