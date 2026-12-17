import type { Request, Response, NextFunction } from "express";
import { cloud, appPath } from "./domains";
import { acceptWorkspace, openWorkspace, sessionFor } from "./handoff";
import { membership } from "./personal-workspace";

const authPages = new Set(["/login", "/register", "/forgot-password", "/reset-password"]);
const assets = /^\/(?:assets\/|fonts\/|icons\/|images\/|favicon\.|logo\.|robots\.txt$|manifest\.|[a-zA-Z0-9._-]+\.(?:svg|png|woff2?)$)/;
const workspaceAuth = new Set(["/api/auth/me", "/api/auth/get-session", "/api/auth/sign-out", "/api/auth/setup-status"]);

export async function cloudRouting(req: Request, res: Response, next: NextFunction) {
  if (!cloud || req.path === "/health") return next();
  const host = cloud.host(req.headers.host);
  if (!host) return res.sendStatus(404);
  const login = host.kind === "login";
  const path = req.path;
  const get = req.method === "GET" || req.method === "HEAD";
  const origin = login ? cloud.login : cloud.origin(host.slug);
  res.set("Cache-Control", "private, no-store");

  if (!login && path === "/cloud/accept" && req.method === "POST") {
    return acceptWorkspace(req, res, host.slug);
  }
  if (login && path === "/api/billing/webhook" && req.method === "POST") {
    const { handleStripeWebhook } = await import("./billing");
    return handleStripeWebhook(req, res);
  }
  if (req.headers.origin && req.headers.origin !== origin) return res.sendStatus(403);
  if (!get && !req.headers.origin && req.headers["sec-fetch-site"] === "cross-site") {
    return res.sendStatus(403);
  }
  if (path === "/cloud/open" && login && req.method === "GET") return openWorkspace(req, res);
  if (path.startsWith("/cloud/")) return res.sendStatus(404);
  if (path === "/api/edition") {
    res.locals.cloud = { login: cloud.login, slug: login ? null : host.slug };
    return next();
  }
  const api = /^\/api(?:\/|$)/i.test(path);
  if (!api && get && assets.test(path) && !path.includes("%")) return next();
  if (login) {
    if (path.startsWith("/api/auth/") || (get && authPages.has(path))) return next();
    if (api || !get || path.startsWith("/webhook")) return res.sendStatus(404);
    return res.redirect(303, "/cloud/open?path=" + encodeURIComponent(appPath(req.originalUrl)));
  }

  // Workspace hosts serve the editor. Registration, recovery and password login stay central.
  if (authPages.has(path)) return res.redirect(303, cloud.login + path);
  if (path.startsWith("/api/auth/") && !workspaceAuth.has(path)) return res.sendStatus(404);
  if (path === "/api/auth/sign-out") return next();
  if (/^\/webhook(?:\/|$)/i.test(path)) return res.sendStatus(404);

  delete req.headers.authorization;
  const session = await sessionFor(req);
  if (!session) {
    if (path === "/api/auth/get-session") return res.json(null);
    if (api || !get) return res.status(401).json({ error: "Authentication required" });
    const target = new URL("/cloud/open", cloud.login);
    target.searchParams.set("workspace", host.slug);
    target.searchParams.set("path", appPath(req.originalUrl));
    return res.redirect(303, target.href);
  }
  const workspace = await membership(session.user.id, host.slug);
  if (!workspace) return res.sendStatus(403);
  const explicit = req.headers["x-workspace-id"];
  if (explicit && explicit !== workspace.id) return res.sendStatus(403);
  const scoped = path.match(/^\/api\/workspaces\/([^/]+)/i);
  if (scoped && scoped[1] !== "can-create" && scoped[1] !== workspace.id) return res.sendStatus(403);
  // A browser session and its hostname are authoritative. Never fall back to another
  // workspace or let a stale bearer token switch the user after the membership check.
  req.headers["x-workspace-id"] = workspace.id;
  if (path === "/api/billing" || path.startsWith("/api/billing/")) {
    if (!get && req.headers.origin !== origin) return res.sendStatus(403);
    const { workspaceBillingRequest } = await import("./billing");
    return workspaceBillingRequest(req, res, workspace.id, session.user, origin);
  }
  res.locals.workspaceId = workspace.id;
  return next();
}
