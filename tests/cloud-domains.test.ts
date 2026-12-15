import { describe, expect, test } from "bun:test";
import { cloudDomains, personalLabel, workspaceLabel, appPath } from "../backend/src/cloud/domains";
import { billingConfig, isProPrice } from "../backend/src/cloud/stripe";
import { provision } from "../backend/src/scripts/setup-cloud-billing";
import type Stripe from "stripe";

describe("Cloud addresses", () => {
  const domain = cloudDomains("nodedrop.test");
  test("accepts only a single workspace label below the configured domain", () => {
    expect(domain.host("KELLY.nodedrop.test:443")).toEqual({ kind: "workspace", slug: "kelly" });
    expect(domain.host("cloud.nodedrop.test")).toEqual({ kind: "login" });
    for (const host of ["", "nodedrop.test", "foo.bar.nodedrop.test", "a.nodedrop.test.evil", "a.nodedrop.test:80",
      "docs.nodedrop.test", "demo.nodedrop.test", "a.nodedrop.test,other.test"]) expect(domain.host(host)).toBeNull();
    for (const slug of ["-bad", "ab-", "app", "www", "api", "xn--fake", "a".repeat(64), "a.b"]) {
      expect(workspaceLabel(slug)).toBe(false);
    }
    expect(personalLabel(" Émilie ")).toBe("emilie");
    expect(personalLabel("☁")).toBe("workspace");
    expect(() => cloudDomains("*.nodedrop.test")).toThrow();
  });
  test("only restores app deep links", () => {
    for (const url of ["//evil.test", "/workflows/../api/auth", "/workflows/%2e%2e/login", "/billing\\test", "/api"]) {
      expect(appPath(url)).toBe("/workflows");
    }
    expect(appPath("/billing?checkout=success")).toBe("/billing?checkout=success");
  });
});

describe("Stripe provisioning", () => {
  test("rejects a mixed test and live environment and wrong price", () => {
    const env = { STRIPE_MODE: "live", STRIPE_SECRET_KEY: "sk_test_dummy", STRIPE_WEBHOOK_SECRET: "whsec_fixture",
      STRIPE_PORTAL_CONFIGURATION_ID: "bpc_fixture", STRIPE_ACCOUNT_ID: "acct_fixture" };
    expect(billingConfig(env)).toBeNull();
    expect(isProPrice({ currency: "eur" } as Stripe.Price, "year")).toBe(false);
  });

  test("requires explicit live checkout activation even with valid restricted credentials", () => {
    const env = { STRIPE_MODE: "live", STRIPE_SECRET_KEY: "rk_live_fixture", STRIPE_WEBHOOK_SECRET: "whsec_fixture",
      STRIPE_PORTAL_CONFIGURATION_ID: "bpc_fixture", STRIPE_ACCOUNT_ID: "acct_fixture" };
    expect(billingConfig(env)?.checkoutEnabled).toBe(false);
    for (const flag of ["false", "1", "TRUE", "true"]) {
      expect(billingConfig({ ...env, STRIPE_LIVE_CHECKOUT_ENABLED: flag })?.checkoutEnabled).toBe(flag === "true");
    }
    expect(billingConfig({ ...env, STRIPE_MODE: "test", STRIPE_SECRET_KEY: "rk_test_fixture" })?.checkoutEnabled).toBe(true);
  });

  for (const live of [false, true]) test("validates and reuses the " + (live ? "live" : "sandbox") + " catalog and portal", async () => {
    const products: any[] = [], catalog: any[] = [], portals: any[] = [], hooks: any[] = [];
    const resource = (data: any[], prefix: string) => ({
      list: async () => ({ data }),
      create: async (args: any) => {
        const item = { id: prefix + data.length, active: true, livemode: live, status: "enabled", type: "recurring", ...args };
        if (item.recurring) item.recurring = { interval_count: 1, usage_type: "licensed", ...item.recurring };
        data.push(item);
        return item;
      },
      update: async () => data[0],
    });
    const stripe = {
      accounts: { retrieveCurrent: async () => ({
        id: "acct_test", country: "GB", charges_enabled: true,
        settings: { dashboard: { display_name: live ? "NodeDrop" : "NodeDrop sandbox" } },
      }) },
      products: resource(products, "prod_"), prices: resource(catalog, "price_"),
      webhookEndpoints: resource(hooks, "we_"), billingPortal: { configurations: resource(portals, "bpc_") },
    } as unknown as Stripe;
    await expect(provision(stripe, "acct_wrong", live, true)).rejects.toThrow();
    await expect(provision(stripe, "acct_test", !live, true)).rejects.toThrow("dedicated NodeDrop");
    expect(await provision(stripe, "acct_test", live, false)).toBeNull();
    expect(products).toHaveLength(0);
    for (let i = 0; i < 2; i++) await provision(stripe, "acct_test", live, true);
    expect(products).toHaveLength(1);
    expect(catalog.map(p => p.unit_amount)).toEqual([1900, 19000]);
    expect(portals).toHaveLength(1);
    expect(portals[0].features.subscription_cancel.mode).toBe("at_period_end");
    expect(hooks).toHaveLength(0);
    // Simulate the dashboard's generated product ID and untagged default portal.
    products[0].id = "prod_dashboard";
    for (const p of catalog) p.product = products[0].id;
    const update = portals[0].features.subscription_update;
    update.products[0].product = products[0].id;
    delete portals[0].metadata;
    for (let i = 0; i < 2; i++) {
      const result = await provision(stripe, "acct_test", live, true, true);
      expect(result?.portal).toBe(portals[0].id);
    }
    expect(products).toHaveLength(1);
    expect(portals).toHaveLength(1);
    expect(catalog).toHaveLength(2);
    expect(hooks).toHaveLength(1);
    expect(hooks[0].url).toBe(live ? "https://cloud.nodedrop.app/api/billing/webhook"
      : "https://cloud.staging.nodedrop.app/api/billing/webhook");
    hooks[0].livemode = !live;
    await expect(provision(stripe, "acct_test", live, true)).rejects.toThrow("Conflicting webhook");
    hooks[0].livemode = live;
    update.default_allowed_updates.push("quantity");
    await expect(provision(stripe, "acct_test", live, true)).rejects.toThrow("Conflicting portal");
    update.default_allowed_updates.pop();
    products.push({ ...products[0], id: "prod_duplicate" });
    await expect(provision(stripe, "acct_test", live, true)).rejects.toThrow("Conflicting product");
    products.pop();
    catalog[0].currency = "gbp";
    await expect(provision(stripe, "acct_test", live, true)).rejects.toThrow("Conflicting price");
  });
});
