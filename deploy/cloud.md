# NodeDrop Cloud

Users start at [Create a workspace](https://cloud.nodedrop.app/register). They enter an email address, verify a six-digit code, set their name and password, and choose a workspace address. Existing users can [sign in](https://cloud.nodedrop.app/login) directly.

Only the central host accepts signup. The browser posts the email to `/api/auth/registration/send-code` and the email and code to `/api/auth/registration/verify-code`. Each code lasts 10 minutes and allows five attempts. A successful check gives this browser a 30-minute, HTTPS-only, HTTP-only cookie bound to the verified address. No account or workspace exists for a new user at this point.

The registration form checks availability at `/api/auth/workspace-availability`. The final `/api/auth/sign-up/email` request must include the verified email, name, password and `workspaceSlug`. The server consumes the verification and creates the user, Free workspace, owner membership and default selection in one transaction. If another user takes the address, the signup rolls back and the user can choose another without repeating verification. One wildcard DNS record covers all tenants. Reserve additional service names with `CLOUD_RESERVED_SLUGS` before launch.

A workspace URL such as `https://nauman.nodedrop.app/billing` sends signed-out visitors through the central login. A single-use POST grants access to the selected host for a validated member. The ticket expires after 30 seconds. Each host has a separate secure, HTTP-only cookie for the same revocable session. Keep the editor and API on the same origin. Never log the handoff form, session cookies, Stripe signatures, or webhook bodies.

## Build and verify

Run from the repository root with Docker, Node 22+ and Bun 1.3.14.

```sh
bun install --frozen-lockfile
bun run build:shared
bun test ./tests/cloud-domains.test.ts ./backend/src/rate-limit/__tests__/login.test.ts
docker build -t nodedrop-cloud:review .
node tests/production-smoke.mjs nodedrop-cloud:review --schema
node tests/production-smoke.mjs nodedrop-cloud:review --cloud
node tests/production-smoke.mjs nodedrop-cloud:review --catalog
node tests/production-smoke.mjs nodedrop-cloud:review --marketplace
```

The schema test upgrades both historical databases in an isolated project. Cloud retains `0005_workspace_billing` at its original timestamp. The combined journal applies `0006_execution_retry` afterward. Earlier staging databases already have that retry column and index, so replay is safe. Keep all existing migration records intact. Back up the database and retain its matching application image and keys before upgrading.

On an API-only deployment, `/health` reports `worker: null` for the embedded worker and a separate `dedicatedWorkers` count. Each worker refreshes its heartbeat every ten seconds. A crashed worker ages out after 30 seconds. Check for at least one dedicated worker before enabling traffic. The API can start and accept queued jobs when no worker is online.

The Cloud test creates an isolated API, worker, Postgres, Redis and a local Mailroom test server. It sends only to synthetic addresses on that server. It uses Stripe's signature implementation with synthetic credentials and fixtures. It makes no Stripe API calls. Verify real Checkout separately in a Stripe sandbox.

## Prepare a separate deployment

1. Use a private environment file outside the source tree. Set `NODEDROP_IMAGE` to an immutable tested image. Generate independent random 32-byte hex values for `POSTGRES_PASSWORD`, `BETTER_AUTH_SECRET`, `JWT_SECRET`, and `CREDENTIAL_ENCRYPTION_KEY`. Back up the credential key with the database. Leave `DISABLE_REGISTRATION=true` and `STRIPE_MODE=off` during routing checks. The demo has its own database and must remain separate.
2. Load a wildcard certificate for `*.nodedrop.app` on the HTTPS entry point of the Coolify Traefik proxy. Use DNS validation or a Cloudflare Origin CA certificate with proxied DNS and Full (strict). Keep the origin private. Only trust forwarded client addresses from the intended proxy chain. Validate login throttling with two different clients.
3. Validate with `docker compose --env-file /private/cloud.env -f deploy/cloud.compose.yml config --quiet`. Start the stack with the same arguments and `up -d --wait`. The API runs migrations. Verify the API and worker health before changing DNS. The low-priority router leaves exact host routes in place.
4. Save the existing cloud CNAME and verify the previous Vercel deployment can be retired. After approval, route the proxied `cloud` record and a proxied wildcard `*` to the new origin. Leave the apex, www, demo, demoapi, docs and playground records unchanged. Check TLS, login, cookies, failed-login limits and membership denial using two separate test workspaces. Confirm the closed demo still has registration disabled.
5. Keep this release in a restricted environment until external workload isolation, outbound network controls, email verification, and recovery are reviewed. Arbitrary Code execution, backup routes and public workflow webhook ingress are disabled on cloud workspace hosts. The Stripe endpoint is separate. Limit registration to the intended audience at the proxy before enabling it in the app. Existing self-hosted deployments omit `CLOUD_BASE_DOMAIN`.

Place a private `mailroom.env` next to the deployed Compose file, outside version control, readable only by the operator. Set `MAILROOM_URL=https://mailroom.xvelopers.com` and `MAILROOM_API_KEY` to the NodeDrop project key. Only the API loads this file. Confirm that Mailroom has a verified `auth.nodedrop.app` sender and an English auth template named `verification-code` with `code` and `minutes` fields. Missing configuration keeps Cloud registration closed.

After verification, set `DISABLE_REGISTRATION=false` to open Free signup and recreate the API and worker. Check `/api/auth/setup-status` and the registration page on the login host. Registration is independent of paid checkout.

## Mailroom

The Cloud API reads an optional private `mailroom.env` beside the deployed Compose file. Store only `MAILROOM_URL=https://mailroom.xvelopers.com` and the NodeDrop project’s `MAILROOM_API_KEY` there. Keep the file outside the repository with mode 0600. The execution worker does not need these credentials. After rotating the key recreate only the API and confirm the Mailroom checklist returns product slug `nodedrop` and domain `nodedrop.app` before revoking the old key.

Keep `auth.nodedrop.app` and `updates.nodedrop.app` reserved for the sending domains. The verification code template belongs to the auth stream. Never send real emails from local tests.

## Subscription setup

Use the dedicated NodeDrop UK account under XVELOPERS LTD. Use its dedicated **NodeDrop sandbox** with a separate test database and the sandbox account ID. The setup command expects the display name **NodeDrop sandbox** for test and **NodeDrop** for live. Set `STRIPE_MODE=test`, `STRIPE_ACCOUNT_ID` and a temporary account-scoped `STRIPE_SETUP_KEY` in a private environment. The provisioning script checks the account ID, dashboard name and country. Run the preview first. For writes, set `STRIPE_SETUP_OUTPUT` to a new absolute file in a private directory outside the repository.

```sh
bun backend/src/scripts/setup-cloud-billing.ts
bun backend/src/scripts/setup-cloud-billing.ts --apply
```

Provisioning reuses the active NodeDrop Cloud Pro product tagged `app=nodedrop-cloud`, including Stripe-generated product IDs. It verifies both recurring prices (`nodedrop_cloud_pro_usd_month_19` at USD 19 and `nodedrop_cloud_pro_usd_year_190` at USD 190) and the portal’s allowed prices. It stops on conflicts and leaves an existing matching portal unchanged. The portal supports invoices, payment methods, price changes with immediate prorated invoicing and end-of-period cancellation. No customer subscription is created by provisioning.

By default, setup leaves event delivery unchanged. For local testing, use the Stripe CLI with sandbox credentials to forward events to the isolated test API and use its temporary signing secret. For a hosted sandbox use `CLOUD_BASE_DOMAIN=staging.nodedrop.app` on a separate stack with its own TLS and routing. The production Compose file only routes production hosts. After verifying the target is served by the correct API over HTTPS, add `--webhook` to the apply command. This registers `https://cloud.staging.nodedrop.app/api/billing/webhook` for the sandbox or `https://cloud.nodedrop.app/api/billing/webhook` for live.

Store the returned `STRIPE_PORTAL_CONFIGURATION_ID` and `STRIPE_WEBHOOK_SECRET` with the API's secrets. An existing webhook keeps its current signing secret. Use `STRIPE_SECRET_KEY` for the runtime, with current-account read, customer creation, price and subscription read, Checkout session read/write and portal session creation permissions. Keep the setup key out of the running application and the worker. Never put Stripe secrets in frontend variables.

Test from the owner menu under **Billing**. Verify monthly and annual Checkout, delivery of signed events, duplicate clicks, portal returns, price changes, payment recovery and cancellations. A browser redirect cannot grant access. Subscription events re-read the current Stripe state for the workspace customer. Active or trialing subscriptions grant Pro, payment delinquency returns the workspace to Free, and a scheduled cancellation retains access until Stripe ends it. No user data is deleted on downgrade. Usage resets by UTC calendar month.

Live Checkout defaults to closed. With `STRIPE_MODE=live` and valid credentials, leave `STRIPE_LIVE_CHECKOUT_ENABLED=false` while verifying delivery. This keeps signed webhooks and the existing customer portal available. Set it to `true` only when ready to accept new paid subscriptions. The sandbox can run Checkout independently.

Before accepting money, complete Stripe activation, review tax and invoice settings, customer communications, cancellation and refund terms, and verify the public HTTPS webhook. Provision live resources separately with the live account ID, live setup key, `STRIPE_MODE=live` and both `--apply --live`. Keep test and live databases, credentials and webhook destinations isolated. Monitor failed deliveries and replay them from Stripe after recovery.

## Rollback

Close registration, set `STRIPE_LIVE_CHECKOUT_ENABLED=false` and preserve webhook processing for existing subscribers. Retain the database, Redis volumes and encryption key. Restore the earlier proxy and DNS records if needed and redeploy the last verified compatible image. Never delete the stack volumes as part of rollback. Disabling checkout does not cancel existing Stripe subscriptions.
