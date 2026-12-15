import { afterEach, expect, test } from "bun:test";
import { once } from "node:events";
import type { Server } from "node:http";
import { toNodeHandler } from "better-auth/node";
import { createHttpApp } from "../../startup/http-app";
import { loginRateLimiter } from "../auth-rate-limiters";
import { rateLimitConfig } from "../rate-limit.config";

let server: Server;
const limit = rateLimitConfig.authLogin.max;

// Exercise the real Express middleware and Better Auth adapter, with no user accounts.
async function fixture(proxyHost?: string) {
  const app = await createHttpApp(proxyHost);
  const auth = toNodeHandler(async (request: Request) =>
    Response.json({ authIp: request.headers.get("x-forwarded-for") }, {
      status: Number(request.headers.get("x-test-status"))
    })
  );
  app.post("/api/auth/sign-in/*", loginRateLimiter, (req, res) => {
    res.setHeader("x-test-ip", req.ip!);
    return auth(req, res);
  });
  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw Error("No local HTTP listener");
  return async (forwarded: string, status = 401) => {
    const response = await fetch("http://127.0.0.1:" + address.port + "/api/auth/sign-in/email", {
      method: "POST",
      headers: { "x-forwarded-for": forwarded, "x-test-status": String(status) },
    });
    return { status: response.status, headers: response.headers, body: await response.json() };
  };
}

afterEach(() => {
  server?.close();
  loginRateLimiter.resetKey("127.0.0.1");
});

test("successful logins leave the failure allowance available", async () => {
  const login = await fixture("127.0.0.1");
  for (let i = 0; i < limit - 1; i++) expect((await login("192.0.2.1", 200)).status).toBe(200);
  const typo = await login("192.0.2.1");
  expect(typo.status).toBe(401);
  expect(typo.headers.has("retry-after")).toBe(false);
  expect((await login("192.0.2.1", 200)).status).toBe(200);
});

test("failed attempts stay with one client and return an accurate cooldown", async () => {
  const login = await fixture("127.0.0.1");
  for (let i = 0; i < limit; i++) expect((await login("192.0.2.2")).status).toBe(401);
  const blocked = await login("192.0.2.2");
  expect(blocked.status).toBe(429);
  expect(Number(blocked.headers.get("retry-after"))).toBeGreaterThan(0);
  expect(blocked.body.error.details.retryAfter).toBe(Number(blocked.headers.get("retry-after")));
  expect((await login("192.0.2.3")).status).toBe(401);
});

test("Express and Better Auth agree on the address supplied by the known proxy", async () => {
  const login = await fixture("127.0.0.1");
  const result = await login("192.0.2.4, 192.0.2.5");
  expect(result.headers.get("x-test-ip")).toBe("192.0.2.5");
  expect(result.body.authIp).toBe("192.0.2.5");
});

test("direct connections ignore forwarded addresses", async () => {
  const login = await fixture();
  const result = await login("192.0.2.6");
  expect(result.headers.get("x-test-ip")).toBe("127.0.0.1");
  expect(result.body.authIp).toBe("127.0.0.1");
});

test("upstream throttles and service outages do not spend the failed-login allowance", async () => {
  const login = await fixture("127.0.0.1");
  for (let i = 0; i < limit; i++) {
    const status = i % 2 ? 503 : 429;
    expect((await login("192.0.2.7", status)).status).toBe(status);
  }
  expect((await login("192.0.2.7")).status).toBe(401);
});

test("a configured proxy does not make other peers trusted", async () => {
  const login = await fixture("192.0.2.8");
  const result = await login("192.0.2.9");
  expect(result.headers.get("x-test-ip")).toBe("127.0.0.1");
  expect(result.body.authIp).toBe("127.0.0.1");
});
