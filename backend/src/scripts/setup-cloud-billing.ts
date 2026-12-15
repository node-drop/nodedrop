// Run once in each Stripe environment with an account-scoped provisioning key.
// This creates catalog and portal resources only. It never creates a customer or charges a card.
import Stripe from "stripe";
import { openSync, writeFileSync, closeSync } from "node:fs";
import { isAbsolute, relative, resolve } from "node:path";
import { events, isProPrice, prices } from "../cloud/stripe";

const productId = "nodedrop_cloud_pro";
const metadata = { app: "nodedrop-cloud", version: "1" };
const webhookURL = "https://cloud.nodedrop.app/api/billing/webhook";

export async function provision(stripe: Stripe, accountId: string, live: boolean, apply: boolean) {
  const account = await stripe.accounts.retrieveCurrent();
  if (account.id !== accountId || account.country !== "GB" ||
      account.settings?.dashboard?.display_name?.toLowerCase() !== "nodedrop") {
    throw new Error("Expected the dedicated NodeDrop UK Stripe account");
  }
  if (live && !account.charges_enabled) throw new Error("Stripe activation is incomplete");
  const endpoints = await stripe.webhookEndpoints.list({ limit: 100 });
  const configs = await stripe.billingPortal.configurations.list({ limit: 100 });
  if (endpoints.has_more || configs.has_more) throw new Error("Review existing account configuration");
  const existing = endpoints.data.filter(e => e.url === webhookURL);
  const portals = configs.data.filter(c => c.metadata?.app === metadata.app);
  if (existing.length > 1 || portals.length > 1 ||
      existing.some(e => e.metadata?.app !== metadata.app || e.status !== "enabled" ||
        events.some(name => !e.enabled_events.includes(name)))) {
    throw new Error("Conflicting webhook or portal configuration");
  }
  const products = await stripe.products.list({ ids: [productId] });
  let product = products.data[0];
  if (product && (!product.active || product.metadata.app !== metadata.app)) throw new Error("Conflicting product");
  const catalog = await stripe.prices.list({ lookup_keys: Object.values(prices).map(p => p.lookup) });
  for (const interval of ["month", "year"] as const) {
    const price = catalog.data.find(p => p.lookup_key === prices[interval].lookup);
    if (price && (!price.active || price.livemode !== live || price.product !== productId || !isProPrice(price, interval))) {
      throw new Error("Conflicting price");
    }
  }
  if (!apply) return null;
  if (!product) product = await stripe.products.create({
    id: productId, name: "NodeDrop Cloud Pro", description: "Pro subscription for one NodeDrop workspace", metadata,
  }, { idempotencyKey: productId });
  const ids = [];
  for (const interval of ["month", "year"] as const) {
    const { lookup, cents } = prices[interval];
    const price = catalog.data.find(p => p.lookup_key === lookup) ?? await stripe.prices.create({
      currency: "usd", unit_amount: cents, product: product.id, lookup_key: lookup, recurring: { interval }, metadata,
    }, { idempotencyKey: lookup });
    ids.push(price.id);
  }
  const features: Stripe.BillingPortal.ConfigurationCreateParams["features"] = {
    invoice_history: { enabled: true }, payment_method_update: { enabled: true },
    subscription_cancel: { enabled: true, mode: "at_period_end" },
    subscription_update: { enabled: true, default_allowed_updates: ["price"],
      products: [{ product: product.id, prices: ids }], proration_behavior: "always_invoice" },
  };
  const portal = portals.length ? await stripe.billingPortal.configurations.update(portals[0].id, { features, active: true })
    : await stripe.billingPortal.configurations.create({
        metadata, features, business_profile: { headline: "Manage your NodeDrop Cloud subscription" },
      }, { idempotencyKey: productId + "-portal" });
  const endpoint = existing[0] ?? await stripe.webhookEndpoints.create({
    url: webhookURL, enabled_events: [...events], metadata, description: "NodeDrop Cloud workspace billing",
  }, { idempotencyKey: productId + "-events" });
  return { portal: portal.id, signingSecret: endpoint.secret };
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
    const result = await provision(new Stripe(key), accountId, live, apply);
    if (result && output !== undefined) {
      writeFileSync(output, "STRIPE_PORTAL_CONFIGURATION_ID=" + result.portal + "\n" +
        (result.signingSecret ? "STRIPE_WEBHOOK_SECRET=" + result.signingSecret + "\n" : ""));
      console.log("Catalog and portal configured. Preserve the existing webhook secret if the endpoint already existed.");
    } else console.log("Account and resource checks passed. No changes were made.");
  } catch (error) {
    console.error("Stripe setup stopped.", error instanceof Stripe.errors.StripeError ? error.type :
      error instanceof Error && !("code" in error) ? error.message : "Check the output path and permissions.");
    process.exitCode = 1;
  } finally {
    if (output !== undefined) closeSync(output);
  }
}
