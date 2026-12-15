import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import express from "express";

/** Resolve the configured ingress on the app's private network before listening. */
export async function createHttpApp(proxyHost?: string) {
  const app = express();
  const proxies = proxyHost ? await lookup(proxyHost, { all: true }) : [];
  // An empty allowlist keeps direct deployments on the socket address.
  app.set("trust proxy", proxies.map(({ address }) => address));

  app.use("/api/auth", (req, res, next) => {
    // Better Auth reads the first forwarded address. Give it only the address
    // resolved by Express, so both limiters use the same client identity.
    const client = req.ip;
    if (!client || !isIP(client)) {
      res.status(400).json({ error: "Invalid client address" });
      return;
    }
    req.headers["x-forwarded-for"] = client;
    next();
  });

  return app;
}
