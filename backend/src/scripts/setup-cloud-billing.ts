// Run once in each Stripe environment with an account-scoped provisioning key.
// Webhook registration is opt-in. This never creates customers or charges a card.
import Stripe from "stripe";
import { openSync, writeFileSync, closeSync } from "node:fs";
import { isAbsolute, relative, resolve } from "node:path";
import { events, isProPrice, prices } from "../cloud/stripe";

const productName = "NodeDrop Cloud Pro";
const defaultProductId = "nodedrop_cloud_pro";
const headline = "Manage your NodeDrop Cloud subscription";
const metadata = { app: "nodedrop-cloud", version: "1" };

// Dashboard-created products have generated IDs and a default portal can have no metadata.
// Reuse only the exact configured catalog and portal, never rewrite a shared portal.
export async function provision(
  stripe: Stripe, accountId: string, live: boolean, apply: boolean, registerWebhook = false,
) {
  const account = await stripe.accounts.retrieveCurrent();
  const expectedName = live ? "nodedrop" : "nodedrop sandbox";
  if (account.id !== accountId || account.country !== "GB" ||
      account.settings?.dashboard?.display_name?.toLowerCase() !== expectedName) {
    throw new Error("Expected the dedicated NodeDrop UK Stripe account for this mode");
  }
  if (live && !account.charges_enabled) throw new Error("Stripe activation is incomplete");
  const url = live ? "https://cloud.nodedrop.app/api/billing/webhook"
    : "https://cloud.staging.nodedrop.app/api/billing/webhook";
  const endpoints = await stripe.webhookEndpoints.list({ limit: 100 });
  const configs = await stripe.billingPortal.configurations.list({
    limit: 100, expand: ["data.features.subscription_update.products"],
  });
  const products = await stripe.products.list({ limit: 100 });
  if (endpoints.has_more || configs.has_more || products.has_more) {
    throw new Error("Review existing account configuration");
  }
  const existing = endpoints.data.filter(e => e.url === url || e.metadata?.app === metadata.app);
  if (existing.length > 1 || existing.some(e => e.url !== url || e.livemode !== live ||
      e.metadata?.app !== metadata.app || e.status !== "enabled" ||
      events.some(name => !e.enabled_events.includes(name)))) {
    throw new Error("Conflicting webhook configuration");
  }
  const candidates = products.data.filter(p =>
    p.id === defaultProductId || p.metadata?.app === metadata.app || p.name === productName);
  const product = candidates[0];
  if (candidates.length > 1 || (product && (!product.active || product.livemode !== live ||
      product.metadata?.app !== metadata.app || product.name !== productName))) {
    throw new Error("Conflicting product");
  }
  const catalog = await stripe.prices.list({ lookup_keys: Object.values(prices).map(p => p.lookup) });
  for (const interval of ["month", "year"] as const) {
    const matches = catalog.data.filter(p => p.lookup_key === prices[interval].lookup);
    const price = matches[0];
    if (matches.length > 1 || (price && (!product || !price.active || price.livemode !== live ||
        price.product !== product.id || !isProPrice(price, interval)))) {
      throw new Error("Conflicting price");
    }
  }
  const portals = configs.data.filter(c => c.metadata?.app === metadata.app ||
    c.business_profile?.headline === headline || c.features.subscription_update.products?.some(p => p.product === product?.id));
  const saved = portals[0];
  if (saved) {
    const { invoice_history, payment_method_update, subscription_cancel, subscription_update } = saved.features;
    const allowed = subscription_update.products?.[0];
    if (portals.length !== 1 || !saved.active || saved.livemode !== live || !product ||
        !invoice_history.enabled || !payment_method_update.enabled || !subscription_cancel.enabled ||
        subscription_cancel.mode !== "at_period_end" || !subscription_update.enabled ||
        subscription_update.proration_behavior !== "always_invoice" ||
        subscription_update.default_allowed_updates.join() !== "price" ||
        subscription_update.products?.length !== 1 || allowed?.product !== product.id ||
        allowed.prices.length !== 2 || catalog.data.length !== 2 ||
        !catalog.data.every(p => allowed.prices.includes(p.id))) {
      throw new Error("Conflicting portal configuration");
    }
  }
  if (!apply) return null;
  const managed = product ?? await stripe.products.create({
    id: defaultProductId, name: productName, description: "Pro subscription for one NodeDrop workspace", metadata,
  }, { idempotencyKey: defaultProductId });
  const ids = [];
  for (const interval of ["month", "year"] as const) {
    const { lookup, cents } = prices[interval];
    const price = catalog.data.find(p => p.lookup_key === lookup) ?? await stripe.prices.create({
      currency: "usd", unit_amount: cents, product: managed.id, lookup_key: lookup, recurring: { interval }, metadata,
    }, { idempotencyKey: lookup });
    ids.push(price.id);
  }
  const features: Stripe.BillingPortal.ConfigurationCreateParams["features"] = {
    invoice_history: { enabled: true }, payment_method_update: { enabled: true },
    subscription_cancel: { enabled: true, mode: "at_period_end" },
    subscription_update: { enabled: true, default_allowed_updates: ["price"],
      products: [{ product: managed.id, prices: ids }], proration_behavior: "always_invoice" },
  };
  const portal = saved ?? await stripe.billingPortal.configurations.create({
    metadata, features, business_profile: { headline },
  }, { idempotencyKey: managed.id + "-portal" });
  const endpoint = existing[0] ?? (registerWebhook ? await stripe.webhookEndpoints.create({
    url, enabled_events: [...events], metadata, description: "NodeDrop Cloud workspace billing",
  }, { idempotencyKey: managed.id + "-events" }) : undefined);
  return { portal: portal.id, signingSecret: endpoint?.secret, webhook: endpoint?.id };
}

if (import.meta.main) {
  const env = process.env;
  const live = env.STRIPE_MODE === "live";
  const apply = process.argv.includes("--apply");
  const key = env.STRIPE_SETUP_KEY, accountId = env.STRIPE_ACCOUNT_ID;
  if (!key || !accountId?.startsWith("acct_") || !["test", "live"].includes(env.STRIPE_MODE ?? "") ||
      !(live ? /^(sk|rk)_live_/ : /^(sk|rk)_test_/).test(key) ||
      (apply && live && !process.argv.includes("--live"))) {
    console.error("Set the NodeDrop Stripe account ID, matching setup key and explicit mode. Live writes also require --live.");
    process.exit(1);
  }
  let output: number | undefined;
  try {
    if (apply) {
      const file = env.STRIPE_SETUP_OUTPUT;
      if (!file || !isAbsolute(file) || !relative(resolve(import.meta.dir, "../../.."), file).startsWith("..")) {
        throw new Error("Choose an output path outside the repository");
      }
      output = openSync(file, "wx", 0o600);
    }
    const result = await provision(new Stripe(key), accountId, live, apply, process.argv.includes("--webhook"));
    if (result && output !== undefined) {
      writeFileSync(output, "STRIPE_PORTAL_CONFIGURATION_ID=" + result.portal + "\n" +
        (result.signingSecret ? "STRIPE_WEBHOOK_SECRET=" + result.signingSecret + "\n" : ""));
      console.log(result.webhook ? "Catalog, portal and webhook configured. Preserve the existing signing secret on reruns."
        : "Catalog and portal configured. No webhook registered.");
    } else console.log("Account and resource checks passed. No changes were made.");
  } catch (error) {
    console.error("Stripe setup stopped.", error instanceof Stripe.errors.StripeError ? error.type :
      error instanceof Error && !("code" in error) ? error.message : "Check the output path and permissions.");
    process.exitCode = 1;
  } finally {
    if (output !== undefined) closeSync(output);
  }
}
