import Stripe from "stripe";

export const prices = {
  month: { lookup: "nodedrop_cloud_pro_usd_month_19", cents: 1900 },
  year: { lookup: "nodedrop_cloud_pro_usd_year_190", cents: 19000 },
} as const;
export type Interval = keyof typeof prices;
export const events = [
  "checkout.session.completed", "checkout.session.expired",
  "customer.subscription.created", "customer.subscription.updated",
  "customer.subscription.deleted", "customer.subscription.paused", "customer.subscription.resumed",
  "invoice.paid", "invoice.payment_failed", "invoice.payment_action_required",
] as const;

export function isProPrice(price: Stripe.Price, interval: Interval) {
  return price.currency === "usd" && price.type === "recurring" &&
    price.unit_amount === prices[interval].cents && price.recurring?.interval === interval &&
    price.recurring.interval_count === 1 && price.recurring.usage_type === "licensed" &&
    price.lookup_key === prices[interval].lookup;
}

export function billingConfig(env = process.env) {
  const key = env.STRIPE_SECRET_KEY, secret = env.STRIPE_WEBHOOK_SECRET;
  const portal = env.STRIPE_PORTAL_CONFIGURATION_ID;
  const account = env.STRIPE_ACCOUNT_ID;
  const live = env.STRIPE_MODE === "live";
  if (!["test", "live"].includes(env.STRIPE_MODE || "") || !key || !secret?.startsWith("whsec_") ||
      !portal?.startsWith("bpc_") || !account?.startsWith("acct_") ||
      !(live ? /^(sk|rk)_live_/ : /^(sk|rk)_test_/).test(key)) return null;
  const stripe = new Stripe(key, { timeout: 6000, maxNetworkRetries: 1 });
  // A verified webhook and working portal do not authorize new live purchases.
  const checkoutEnabled = !live || env.STRIPE_LIVE_CHECKOUT_ENABLED === "true";
  return { stripe, secret, portal, live, account, checkoutEnabled };
}

export type Billing = NonNullable<ReturnType<typeof billingConfig>>;

export async function assertAccount(config: Billing) {
  const account = await config.stripe.accounts.retrieveCurrent();
  if (account.id !== config.account || account.country !== "GB") throw new Error("Wrong billing account");
}

export function subscriptionState(sub: Stripe.Subscription, workspaceId: string) {
  const item = sub.items.data[0], price = item?.price;
  const interval = price?.recurring?.interval;
  if (sub.metadata.workspaceId !== workspaceId || sub.items.data.length !== 1 || item.quantity !== 1 ||
      (interval !== "month" && interval !== "year") || !isProPrice(price, interval as Interval)) return null;
  const periodEnd = new Date(item.current_period_end * 1000);
  const cancelAt = sub.cancel_at ? new Date(sub.cancel_at * 1000) : sub.cancel_at_period_end ? periodEnd : null;
  return {
    subscriptionId: sub.id, interval, status: sub.status, periodEnd, cancelAt,
    paid: ["active", "trialing"].includes(sub.status) && !sub.pause_collection,
  };
}
