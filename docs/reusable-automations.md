# Reusable automations

## Run the examples

Open Templates in a workspace, choose a template, select **Use**, then **Start Building**. Run the saved workflow manually. The examples start inactive. Automations in the workspace menu shows pending requests, jobs, goals, agent profiles and policy. A workflow waiting for a decision can remain paused when the editor closes.

| Template path | Try it with | Expected outcome |
| --- | --- | --- |
| `/templates/seo-review` | Included metrics | Review the prioritized pages in Automations. Approve to upsert the latest report in SEO reports. |
| `/templates/editorial-plan` | Included release text | Inspect topics, sources and relevance without a model. |
| `/templates/campaign-progress` | A goal called Campaign | Run twice with the same demo receipt. Progress increases once. |
| `/templates/social-preview` | GetSocialMCP and one account ID | Check text and destination, then decide. The example ends at review. |
| `/templates/site-health` | Browser profile with a public HTTPS page | Check title, description, robots and internal links. |
| `/templates/release-checks` | Git and a test profile | Test a pinned revision, then review. |
| `/templates/tested-change` | A test profile with a committed test.js containing one occurrence of old | Test a single replacement on a disposable snapshot. |
| `/templates/business-report` | OpenAI and included example numbers | Review a draft and store it in Briefings. |
| `/templates/support-review` | OpenAI and an example ticket | Save an approved reply in Support without sending it. |

For a second site, duplicate SEO opportunity review. Replace Sample input with Google Search Console → Pages, select the property's credential and set the site. Give each report a different key, such as `site-one-latest` and `site-two-latest`. For a history, use a unique site and date key per report. Replace the manual trigger with a schedule only when the data and review path are ready.

## Data flow

Each new node uses the ordinary main input and output. Choose an operation, fill in visible fields and use Options for extra JSON. Nonempty fields override matching options. Use expressions such as `{{json.id}}` for incoming values. Keep credentials, tokens and sensitive data out of options, prompts, examples and execution history.

* Google Search Console emits rows with named dimensions. Pages feeds SEO Analysis → Rank directly. Compare returns current rows and previous metrics. Check pagination flags before treating a report as complete. CTR thresholds use percentage points. SEO Analysis and Content Discovery accept HTTPS sources. Discovery scores supplied public text and filters similar items using the history option.
* Google Analytics 4 takes a numeric property ID. Use traffic, acquisition, landing pages or a custom report. Stripe reads payments, refunds, subscriptions and balance transactions. Preserve currency and minor units when combining revenue with traffic. Map metrics and dates into the business template's summary field.
* HTML → Page metadata extracts text, tags, headings, links and structured data. GitHub → List releases supplies another source for discovery. The OpenAI node supports chat, structured output, images and vision. Workspace profiles supply shared instructions, model and knowledge to OpenAI and to AI Agent where that package is enabled.
* Data Tables supports insert, get, upsert, update, list, remove and summarize. A table belongs to the current workspace. For progress use a goal name and a stable, confirmed event ID. The node counts unique receipts. It cannot verify publication on its own. Feed it a verified provider status, never a draft or queue acknowledgment.
* Human Approval defaults to workspace owners and admins. Set Reviewer user ID to assign one member. The default expiry is 24 hours. An approval resumes the saved input with jobId and jobResult. Reject and Request changes stop the run. Review one proposed action at a time.
* Repository, AI Coding Agent, Build & Test and Browser Automation pause until a matching runner returns a result. Subsequent runner nodes inherit revision and patch from jobResult. Provide all required files and test dependencies in the profile. A failed or expired lease requires investigation before starting another run.
* In execution details, replay only a step, through it or from it on a saved linear path. Starting mid-path needs a single successful saved upstream item. Branches, writes and unsupported operations require a fresh execution. Replaying a model or runner step can still consume resources.

## Credentials and controlled actions

Use the credentials picker. For Google OAuth enable the required API and include the matching advanced scope `https://www.googleapis.com/auth/webmasters.readonly` or `https://www.googleapis.com/auth/analytics.readonly`. Reconnect after scope changes. Use a restricted Stripe test key in API Key, a GitHub credential for repository operations and service-specific bearer credentials for GetSocialMCP and Deployment. Use separate credentials per environment.

* GetSocialMCP → Preview → Human Approval → GetSocialMCP → Submit checks one account again before publishing or scheduling. Use an ISO timestamp with time zone for schedules. Upload image is a separate external write. Check Status against the returned post ID before counting it.
* Pass a tested patch to GitHub → Prepare branch and commit → Human Approval → Commit approved change. Use a fresh branch name with letters, numbers, dots, underscores or hyphens. To merge, use Prepare verified merge → Human Approval → Merge approved commit. Keep GitHub branch protection and required checks enabled.
* Deployment reads Coolify, Cloudflare Pages, Workers builds and GitHub Actions history. Configure the HTTPS origin in NODEDROP_COOLIFY_ORIGIN for Coolify. For release or rollback, use Prepare dispatch → Human Approval → Dispatch with a trusted GitHub workflow that accepts and checks out the pinned sha input. A successful dispatch only means accepted. Confirm the deployment and check the rendered site separately.

The managed submit operations require the approved action in the same execution and reserve the approval before sending. If an external response is lost, check the provider before retrying. These protections do not govern arbitrary HTTP nodes or external credentials. Restrict workspace access and provider permissions accordingly.

Workspace policy controls new runner jobs, reviews, profiled calls, image generation and managed writes. The daily and per-agent monthly limits count requests in UTC. They do not measure currency. An empty profile list allows all configured profiles. Pause does not interrupt work already running. A model configured directly in a runner has its own provider limits.

## Connect a private runner

1. Use a dedicated machine or account with Node 22+, Git, Chrome and Docker as required by the operations. Copy [profile.example.json](../scripts/automation-runner/profile.example.json) outside the repository. Set the server origin, root, files, URL and permissions. Use HTTPS beyond loopback. Keep only the operations needed.
2. Generate a private random token of at least 32 bytes. Set NODEDROP_RUNNER_TOKEN only on the runner. Compute the lowercase SHA-256 digest of the token string. The following PowerShell commands keep the raw token out of the console.

```powershell
$env:NODEDROP_RUNNER_TOKEN = node -p "require('node:crypto').randomBytes(32).toString('hex')"
node -p "require('node:crypto').createHash('sha256').update(process.env.NODEDROP_RUNNER_TOKEN).digest('hex')"
```

3. In the server configuration set NODEDROP_RUNNERS to the JSON below with your workspace ID and digest. The authenticated GET /api/automations response includes data.workspace. Apply the server configuration to your installation. The local demo starts with no registered runners.

```json
[{"workspace":"WORKSPACE_ID","profiles":["website"],"sha256":"LOWERCASE_HEX_DIGEST"}]
```

4. From the project root install the runner dependencies and start polling with the private profile. Preload the image before using Build & Test.

```powershell
npm ci --prefix scripts/automation-runner --ignore-scripts
docker pull node:24-bookworm-slim
node scripts/automation-runner/runner.mjs C:/private/website.json
```

The runner makes outbound requests. Git snapshots contain only listed committed files. Keep secrets out of those files and any browser output. Docker uses a read-only source mount, a disposable working directory, no network and an operator-defined command. Supply a compatible image with sh and preinstalled dependencies. Browser actions use the configured URL and optional fixed steps with selector and action (click, fill or wait). Screenshot comparison uses exact SHA-256 equality.

The example enables deterministic replacement. To enable model editing, explicitly allow ai-coding-agent.propose or ai-coding-agent.review. Add a model object with endpoint (full HTTPS Chat Completions URL), name and keyEnv (environment variable name) to the profile. The selected file and task are sent to that model.

## Verify locally

```powershell
bun install --frozen-lockfile
bun run build:shared
bun run typecheck:backend
bun run typecheck:frontend
bun run test:backend
bun run test:frontend
node --test scripts/automation-runner/runner.test.mjs
docker build -t nodedrop-candidate:local .
node tests/production-smoke.mjs nodedrop-candidate:local --schema
node tests/production-smoke.mjs nodedrop-candidate:local --automation --ui
```

The runner tests need the image and Chrome. The smoke test uses a fresh Compose project, verifies the editor and review flow and removes its own test data. Provider fixtures exercise request and response handling without connecting live accounts. See the [release checklist](../AUTOMATION-TODO.md) before enabling real actions.
