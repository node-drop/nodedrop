// The first API issued the state. Complete the callback in a separate process.
// Only the provider exchange is simulated. Never send credentials off the test stack.
import assert from "node:assert/strict";
import express from "express";
import { eq } from "drizzle-orm";
import { db } from "./src/db/client";
import { sessions } from "./src/db/schema/auth";
import { oauthProviderRegistry } from "./src/oauth/OAuthProviderRegistry";
import { CredentialServiceDrizzle } from "./src/services/CredentialService.drizzle";
import router from "./src/routes/oauth-generic";

const row = await db.query.sessions.findFirst({ where: eq(sessions.userId, fixture.actor) });
global.credentialService = new CredentialServiceDrizzle();
global.credentialService.registerCoreCredentials();
let calls = 0;
oauthProviderRegistry.register({
  name: "google",
  async exchangeCodeForTokens({ code, redirectUri }) {
    assert.equal(code, "test-code");
    assert.equal(redirectUri, fixture.redirect);
    calls++;
    return { accessToken: "test-access", refreshToken: "test-refresh", expiresIn: 3600 };
  },
});
const app = express();
app.use(express.json(), router);
app.use((error, req, res, next) => res.sendStatus(error.statusCode || 500));
const server = app.listen(0, "127.0.0.1");
await new Promise(resolve => server.once("listening", resolve));
const url = "http://127.0.0.1:" + server.address().port + "/oauth/callback";
const submit = () => fetch(url, {
  method: "POST",
  headers: { authorization: "Bearer " + row.token, "content-type": "application/json", "x-workspace-id": fixture.workspace },
  body: JSON.stringify({ code: "test-code", state: fixture.state }),
});
const results = await Promise.all([submit(), submit()]);
assert.deepEqual(results.map(r => r.status).sort(), [200, 400]);
assert.equal(calls, 1);
const result = await results.find(r => r.ok).json();
assert.ok(result.data.credential.id);
assert.ok(!/test-access|test-refresh|clientSecret/.test(JSON.stringify(result)));
const stored = await global.credentialService.getCredential(result.data.credential.id, fixture.actor, { workspaceId: fixture.workspace });
assert.equal(stored.data.accessToken, "test-access");
server.close();
process.exit(0);
