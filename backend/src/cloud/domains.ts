// Host routing is opt-in. Regular self-hosted installs keep their existing URLs.
const label = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const reserved = new Set([
  "admin", "api", "app", "auth", "billing", "blog", "cdn", "cloud", "console",
  "dashboard", "demo", "demoapi", "dev", "doc", "docs", "ftp", "help", "hooks",
  "login", "mail", "mx", "ns1", "ns2", "playground", "register", "sso",
  "staging", "static", "status", "support", "webhooks", "www",
  ...(process.env.CLOUD_RESERVED_SLUGS || "").toLowerCase().split(",").map(s => s.trim()),
]);

export function workspaceLabel(value: unknown): value is string {
  return typeof value === "string" && label.test(value) && !value.startsWith("xn--") && !reserved.has(value);
}

export function personalLabel(name: string | null, suffix = ""): string {
  const clean = (name ?? "").normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "-").slice(0, 45).replace(/^-+|-+$/g, "");
  const base = clean || "workspace";
  return base + (suffix ? "-" + suffix : "");
}

export function cloudDomains(root: string) {
  if (root.length > 189 || root.split(".").length < 2 || !root.split(".").every(p => label.test(p))) {
    throw new Error("CLOUD_BASE_DOMAIN must be a DNS domain without scheme, wildcard or port");
  }
  const login = "https://cloud." + root;
  function host(authority?: string) {
    const value = (authority || "").toLowerCase().replace(/:443$/, "");
    if (value === "cloud." + root) return { kind: "login" } as const;
    if (!value.endsWith("." + root)) return null;
    const slug = value.slice(0, -(root.length + 1));
    return workspaceLabel(slug) ? { kind: "workspace", slug } as const : null;
  }
  function origin(slug: string) {
    if (!workspaceLabel(slug)) throw new Error("Invalid workspace address");
    return "https://" + slug + "." + root;
  }
  return { root, login, host, origin };
}

export const cloud = process.env.CLOUD_BASE_DOMAIN ? cloudDomains(process.env.CLOUD_BASE_DOMAIN) : null;
if (cloud && (process.env.NODEDROP_EDITION !== "cloud" || process.env.BETTER_AUTH_URL !== cloud.login ||
    process.env.FRONTEND_URL !== cloud.login || !process.env.BETTER_AUTH_SECRET)) {
  throw new Error("Cloud subdomains require Cloud edition, an auth secret and both app URLs set to " + cloud.login);
}

// Only app routes are valid after login. Never redirect to auth, API or another host.
export function appPath(value: unknown): string {
  if (typeof value !== "string" || value.length > 2048 || value.includes("\\") || /\p{Cc}/u.test(value)) return "/workflows";
  if (!/^\/(?:workflows|workspace|billing|custom-nodes|executions|profile|webhook-requests)(?:[/?]|$)/.test(value)) return "/workflows";
  const parsed = new URL(value, "https://example.invalid");
  if (parsed.pathname !== value.split("?")[0]) return "/workflows";
  return parsed.pathname + parsed.search;
}
