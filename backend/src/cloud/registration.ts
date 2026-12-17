import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { and, eq, gt } from "drizzle-orm";
import type { Request, Response } from "express";
import { z } from "zod";
import { db } from "../db/client";
import { users, verifications } from "../db/schema/auth";
import { getRedisClient } from "../config/redis";
import { cloud } from "./domains";
import type { WorkspaceTransaction } from "./personal-workspace";

const codeMinutes = 10;
const proofMinutes = 30;
const maxAttempts = 5;
export const signupCookie = "__Host-nd_signup";
const emailSchema = z.string().trim().max(254).email().transform(v => v.toLowerCase());

export function registrationEmail(input: unknown) {
  return emailSchema.safeParse(input).data;
}

function mailroomURL() {
  const url = process.env.MAILROOM_URL;
  // The disposable Compose tests use a private, local mail sink.
  if (cloud?.root.endsWith(".test") && url === "http://mailroom:3499") return url;
  if (url === "https://mailroom.xvelopers.com") return url;
}

export function registrationEnabled() {
  return process.env.DISABLE_REGISTRATION !== "true" &&
    (!cloud || !!(mailroomURL() && process.env.MAILROOM_API_KEY));
}

function digest(value: string) {
  return createHmac("sha256", process.env.BETTER_AUTH_SECRET!).update("nd-signup:" + value).digest("hex");
}

function proofHash(proof: string) {
  return createHash("sha256").update(proof).digest("hex");
}

async function deliver(email: string, code: string) {
  const response = await fetch(mailroomURL() + "/v1/send", {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(10_000),
    headers: {
      "Authorization": "Bearer " + process.env.MAILROOM_API_KEY,
      "Content-Type": "application/json", "User-Agent": "NodeDropCloud/1.0",
    },
    body: JSON.stringify({ template: "verification-code", to: email, locale: "en", data: { code, minutes: codeMinutes } }),
  });
  return response.ok && (await response.json() as { status?: string }).status === "sent";
}

export async function sendSignupCode(req: Request, res: Response) {
  const email = registrationEmail(req.body?.email);
  if (!email) return res.status(400).json({ message: "Enter a valid email address." });
  const key = digest(email);
  const redis = await getRedisClient();
  const cooldown = "nd:signup:cooldown:" + key;
  if (!await redis.set(cooldown, "1", { NX: true, EX: 60 })) {
    const wait = Math.max(1, await redis.ttl(cooldown));
    return res.set("Retry-After", String(wait)).status(429).json({ message: "Wait before requesting another code." });
  }
  const bucket = "nd:signup:hour:" + key;
  const [count] = await redis.multi().incr(bucket).expire(bucket, 3600, "NX").exec();
  if (Number(count) > 5) {
    return res.set("Retry-After", String(Math.max(60, await redis.ttl(bucket))))
      .status(429).json({ message: "Too many codes requested. Please try again later." });
  }
  const code = randomInt(1_000_000).toString().padStart(6, "0");
  if (!await deliver(email, code).catch(() => false)) {
    await redis.del(cooldown);
    return res.status(503).json({ message: "We couldn’t send your code. Check your email address and try again." });
  }
  const id = "nd-code:" + key;
  const fields = {
    value: digest(email + ":" + code) + ":0",
    expiresAt: new Date(Date.now() + codeMinutes * 60_000), updatedAt: new Date(),
  };
  await db.insert(verifications).values({ id, identifier: id, ...fields })
    .onConflictDoUpdate({ target: verifications.id, set: fields });
  return res.json({ sent: true, retryAfter: 60 });
}

export async function verifySignupCode(req: Request, res: Response) {
  const email = registrationEmail(req.body?.email);
  const code = req.body?.code;
  const invalid = () => res.status(400).json({ message: "That code is incorrect or expired. Try again or request a new code." });
  if (!email || typeof code !== "string" || !/^\d{6}$/.test(code)) return invalid();
  const key = digest(email);
  const id = "nd-code:" + key;
  const proof = randomBytes(32).toString("base64url");
  const result = await db.transaction(async tx => {
    // Lock the challenge so concurrent submissions cannot reuse it or race the attempt limit.
    const [row] = await tx.select().from(verifications).where(eq(verifications.id, id)).for("update");
    if (!row) return "invalid";
    const [stored, attempts] = row.value.split(":");
    const expired = row.expiresAt.getTime() <= Date.now();
    const matches = !expired && timingSafeEqual(Buffer.from(stored), Buffer.from(digest(email + ":" + code)));
    if (!matches && !expired && Number(attempts) + 1 < maxAttempts) {
      await tx.update(verifications).set({ value: stored + ":" + (Number(attempts) + 1) }).where(eq(verifications.id, id));
      return "invalid";
    }
    await tx.delete(verifications).where(eq(verifications.id, id));
    if (!matches) return "invalid";
    const [existing] = await tx.select({ id: users.id }).from(users).where(eq(users.email, email)).limit(1);
    if (existing) return "existing";
    const fields = {
      value: proofHash(proof), expiresAt: new Date(Date.now() + proofMinutes * 60_000), updatedAt: new Date(),
    };
    const grant = "nd-verified:" + key;
    await tx.insert(verifications).values({ id: grant, identifier: grant, ...fields })
      .onConflictDoUpdate({ target: verifications.id, set: fields });
    return "verified";
  });
  if (result === "invalid") return invalid();
  if (result === "existing") return res.json({ existing: true });
  res.cookie(signupCookie, proof, {
    secure: true, httpOnly: true, sameSite: "strict", path: "/", maxAge: proofMinutes * 60_000,
  });
  return res.json({ verified: true });
}

// A failed account or address claim rolls back this deletion as part of the same transaction.
export async function consumeSignupProof(tx: WorkspaceTransaction, email: string, proof: unknown) {
  if (typeof proof !== "string" || !/^[\w-]{43}$/.test(proof)) return false;
  const rows = await tx.delete(verifications).where(and(
    eq(verifications.id, "nd-verified:" + digest(email)), eq(verifications.value, proofHash(proof)),
    gt(verifications.expiresAt, new Date()),
  )).returning({ id: verifications.id });
  return rows.length === 1;
}
