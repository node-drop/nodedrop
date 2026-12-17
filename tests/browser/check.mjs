import { chromium } from "playwright";
import assert from "node:assert/strict";

/** Called only with the temporary project's origin and synthetic account. */
export async function verifyBrowser({ origin, account, flow, job, startWorker, checkPersisted, checkDeletion }) {
  assert.match(origin, /^http:\/\/localhost:\d+$/);
  const browser = await chromium.launch({ channel: "chromium", headless: true });
  const signup = await browser.newPage();
  const page = await browser.newPage();
  page.setDefaultTimeout(12000);
  const failures = [];
  page.on("pageerror", error => failures.push(error.name));
  page.on("response", response => {
    if (response.status() >= 400 && response.url().startsWith(origin + "/api/")) {
      failures.push(response.status() + " " + new URL(response.url()).pathname.slice(0, 90));
    }
  });
  let step = "sign in";
  try {
    step = "registration";
    await signup.goto(origin + "/register");
    signup.setDefaultTimeout(12000);
    await signup.getByPlaceholder("First name").fill("Browser");
    await signup.getByPlaceholder("Last name").fill("Example");
    await signup.getByPlaceholder("Enter your email").fill(crypto.randomUUID()+"@example.com");
    const password = crypto.randomUUID()+"Aa1!";
    await signup.getByPlaceholder("Create a password").fill(password);
    await signup.getByPlaceholder("Confirm your password").fill(password);
    await signup.getByRole("button",{name:"Create account",exact:true}).click();
    await signup.waitForURL(/\/workflows/);
    await signup.close();
    console.log("PASS browser registration");
    step = "sign in";
    await page.goto(origin + "/login");
    await page.getByPlaceholder("Enter your email").fill(account.email);
    await page.locator('input[type="password"]').fill(account.password);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page.waitForURL(url => !url.pathname.startsWith("/login"), { timeout: 12000 });
    console.log("Browser signed in");

    step = "credential creation";
    await page.getByRole("button",{name:"All Credentials",exact:true}).first().click();
    await page.getByText("Create Credential",{exact:true}).first().click();
    await page.getByPlaceholder("Search credential types...").fill("HTTP Basic Auth");
    await page.getByText("HTTP Basic Auth",{exact:true}).first().click();
    await page.getByPlaceholder("Enter a name for this credential").fill("Browser fixture");
    await page.getByPlaceholder("Enter username",{exact:true}).fill("synthetic");
    await page.getByPlaceholder("Enter password",{exact:true}).fill(crypto.randomUUID());
    await page.getByRole("button",{name:"Create",exact:true}).click();
    await page.getByText("Browser fixture",{exact:true}).first().waitFor();
    console.log("PASS browser credential creation");
    step = "create workflow";
    await page.goto(origin + "/workflows/new");
    const title = "Browser smoke workflow " + crypto.randomUUID().slice(0,6);
    await page.getByPlaceholder("e.g., Customer Onboarding Flow").fill(title);
    await page.getByRole("button", { name: "Start Building" }).click();
    await page.waitForURL(/\/workflows\/[^/]+\/edit/, { timeout: 12000 });
    const id = new URL(page.url()).pathname.split("/")[2];
    assert.notEqual(id, "new");
    assert.equal((await account.call("workflows/" + id)).name, title);
    step = "editor reload";
    await page.reload();
    await page.getByText(title, { exact: true }).first().waitFor();
    console.log("Browser created and reloaded a saved workflow");

    step = "template import";
    const webhook = crypto.randomUUID();
    const template = { name:"Webhook starter", description:"Browser fixture", active:false,
      nodes:[{id:"start", type:"webhook-trigger", name:"Start", parameters:{webhookUrl:webhook,httpMethod:"POST"},
        position:{x:120,y:140},disabled:false,credentials:[]}],connections:[],tags:[],settings:{} };
    await page.getByRole("button",{name:"Workflow actions"}).click();
    const picker = page.waitForEvent("filechooser");
    await page.getByText("Import Workflow",{exact:true}).first().click();
    await (await picker).setFiles({name:"starter.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify({version:"1.0.0", workflow:template,exportedAt:new Date().toISOString()}))});
    await page.getByText("Workflow imported successfully").first().waitFor();
    step = "activate imported webhook";
    await page.getByRole("button",{name:"Inactive",exact:true}).click();
    await page.getByRole("button",{name:"Save",exact:true}).first().click();
    await page.getByRole("button",{name:"Save",exact:true, disabled:true}).first().waitFor();
    await page.reload();
    await page.getByRole("button",{name:"Active",exact:true}).waitFor();
    const webhookResponse = await page.request.post(origin + "/webhook/" + webhook,{data:{example:true}});
    assert.ok(webhookResponse.ok());
    console.log("PASS browser template import, activation and webhook");
    step = "queued history";
    await page.goto(origin + "/executions");
    await page.getByText(flow.name, { exact: true }).first().waitFor();
    const rowFor = id => page.getByRole("row").filter({ hasText: flow.name })
      .filter({ hasText: "Execution ID: " + id.slice(0, 8) });
    let row = rowFor(job.executionId);
    await row.getByRole("cell").first().getByText(/^queued$/i).waitFor();
    assert.equal((await account.call("executions/" + job.executionId)).status, "QUEUED");

    step = "history layout";
    for (const width of [1280, 375]) {
      await page.setViewportSize({ width, height: 800 });
      await page.waitForFunction(() => document.documentElement.scrollWidth <= window.innerWidth &&
        [...document.querySelectorAll("main")].every(panel => panel.scrollWidth <= panel.clientWidth));
      await row.getByRole("cell").first().getByText(/^queued$/i).waitFor();
    }
    await page.setViewportSize({ width: 1280, height: 720 });

    step = "cancel and retry from history";
    const source = job.executionId;
    await row.getByRole("button", { name: "Cancel", exact: true }).click();
    await row.getByRole("cell").first().getByText(/^cancelled$/i).waitFor();
    assert.equal((await account.call("executions/" + source)).status, "CANCELLED");
    page.once("dialog", dialog => dialog.accept());
    const retryResponse = page.waitForResponse(r => r.url().endsWith("/" + source + "/retry"));
    await row.getByRole("button", { name: "Retry", exact: true }).click();
    const response = await retryResponse;
    assert.equal(response.status(), 201);
    job = (await response.json()).data;
    assert.equal(job.retryOf, source);
    row = rowFor(job.executionId);
    await row.getByRole("cell").first().getByText(/^queued$/i).waitFor();
    console.log("Browser cancelled a queued run and retried its saved snapshot");
    let releaseQueued;
    if (process.argv.includes("--reconnect")) {
      step = "offline and out-of-order polling";
      const { holdQueuedResponse } = await import("../staging-drills.mjs");
      releaseQueued = await holdQueuedResponse(page, job.executionId);
    }
    step = "worker recovery";
    startWorker();
    for (let i = 0; i < 50; i++) {
      if ((await account.call("executions/" + job.executionId)).status === "SUCCESS") break;
      await page.waitForTimeout(400);
    }
    const result = await account.call("executions/" + job.executionId);
    assert.equal(result.status, "SUCCESS");
    assert.equal(result.nodeExecutions.length, 1);
    step = "completed history";
    await row.getByRole("cell").first().getByText(/^success$/i).waitFor();
    if (releaseQueued) await releaseQueued(row);
    await page.reload();
    await page.getByText(flow.name, { exact: true }).first().waitFor();
    assert.equal(result.retryOf, source);
    await row.getByRole("cell").first().getByText(/^success$/i).waitFor();
    checkPersisted(job.executionId);
    step = "deletion and history reload";
    await checkDeletion(source);
    await page.reload();
    await row.getByRole("cell").first().getByText(/^success$/i).waitFor();
    assert.equal(await rowFor(source).count(), 0);
    checkPersisted(job.executionId);
    console.log("Verified failed delete rollback, successful delete and refreshed history");
    assert.equal(failures.length, 0);
    console.log("PASS browser sign-in, create, reload and recovered execution", job.executionId);
  } catch (error) {
    // Limit diagnostics to the synthetic installation. Never print field values or URLs with queries.
    const ui = await page.locator("body").innerText({ timeout: 2000 }).catch(() => "");
    console.error("Browser failure", step, error.name, failures.slice(-6),
      ui.replaceAll(account.email, "[email]").replaceAll(account.password, "[redacted]").slice(-700));
    throw new Error("Browser check failed during " + step);
  } finally {
    await browser.close();
  }
}
