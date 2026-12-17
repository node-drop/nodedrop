import { createHash, randomBytes } from "node:crypto";
import { symmetricDecrypt, symmetricEncrypt } from "better-auth/crypto";
import { fromNodeHeaders } from "better-auth/node";
import type { Request, Response } from "express";
import { auth } from "../config/auth";
import { getRedisClient } from "../config/redis";
import { appPath, cloud, workspaceLabel } from "./domains";
import { ensurePersonalWorkspace, membership } from "./personal-workspace";

const nextCookie = "__Host-nd_next";
const hostOnly = { secure: true, httpOnly: true, sameSite: "lax" as const, path: "/" };
const ticketKey = (slug: string, ticket: string) =>
  "nd:handoff:" + slug + ":" + createHash("sha256").update(ticket).digest("hex");

export async function sessionFor(req: Request) {
  const session = await auth.api.getSession({ headers: fromNodeHeaders(req.headers) });
  return session?.user.active === false ? null : session;
}

// Only the login host can issue this short-lived form. The cookie stays server-side.
// Redis holds ciphertext, and the browser holds a one-time random key in a POST body.
export async function openWorkspace(req: Request, res: Response) {
  if (!cloud) return res.sendStatus(404);
  res.set("Cache-Control", "private, no-store");
  const pending = req.cookies[nextCookie];
  const saved = new URLSearchParams(typeof pending === "string" ? pending : "");
  const slug = req.query.workspace ?? saved.get("workspace");
  const path = appPath(req.query.path ?? saved.get("path"));
  if (slug !== null && !workspaceLabel(slug)) return res.sendStatus(404);
  const cookie = (await auth.$context).authCookies.sessionToken.name;
  const session = await sessionFor(req);
  if (!session || !req.cookies[cookie]) {
    const next = new URLSearchParams({ path });
    if (slug) next.set("workspace", slug);
    res.cookie(nextCookie, next.toString(), { ...hostOnly, maxAge: 600_000 });
    return res.redirect(303, "/login");
  }
  res.clearCookie(nextCookie, hostOnly);
  const userId = session.user.id;
  const workspace = slug ? await membership(userId, slug) : await ensurePersonalWorkspace(userId);
  if (!workspace || !workspaceLabel(workspace.slug)) {
    return res.status(403).send('<p>This account does not have access to that workspace.</p><a href="/cloud/open">Open my workspace</a>');
  }
  const origin = cloud.origin(workspace.slug);
  const ticket = randomBytes(32).toString("base64url");
  const nonce = randomBytes(18).toString("base64");
  const data = JSON.stringify({ value: req.cookies[cookie], id: workspace.id, userId, path });
  const encrypted = await symmetricEncrypt({ key: ticket, data });
  const redis = await getRedisClient();
  await redis.set(ticketKey(workspace.slug, ticket), encrypted, { EX: 30 });
  res.set({
    "Referrer-Policy": "origin",
    "Content-Security-Policy": "default-src 'none'; script-src 'nonce-" + nonce +
      "'; form-action " + origin + "; frame-ancestors 'none'; base-uri 'none'",
  });
  return res.type("html").send('<!doctype html><meta charset="utf-8"><title>Opening workspace</title>' +
    '<form method="post" action="' + origin + '/cloud/accept">' +
    '<input type="hidden" name="ticket" value="' + ticket + '">' +
    '<noscript><button>Open workspace</button></noscript></form>' +
    '<script nonce="' + nonce + '">document.forms[0].submit()</script>');
}

export async function acceptWorkspace(req: Request, res: Response, slug: string) {
  res.set("Cache-Control", "private, no-store");
  if (!cloud || req.headers.origin !== cloud.login || !req.is("application/x-www-form-urlencoded")) {
    return res.sendStatus(403);
  }
  const ticket = req.body?.ticket;
  if (typeof ticket !== "string" || !/^[\w-]{43}$/.test(ticket)) return res.sendStatus(400);
  const redis = await getRedisClient();
  const data = await redis.getDel(ticketKey(slug, ticket));
  if (!data) return res.status(410).send('This sign-in has expired. <a href="/">Try again</a>');
  const grant = JSON.parse(await symmetricDecrypt({ key: ticket, data }));
  const cookie = (await auth.$context).authCookies.sessionToken.name;
  const headers = new Headers({ cookie: cookie + "=" + encodeURIComponent(grant.value) });
  const active = await auth.api.getSession({ headers });
  if (!active || active.user.active === false || active.user.id !== grant.userId ||
      (await membership(active.user.id, slug))?.id !== grant.id) return res.sendStatus(403);
  res.cookie(cookie, grant.value, { ...hostOnly, expires: new Date(active.session.expiresAt) });
  return res.redirect(303, appPath(grant.path));
}
