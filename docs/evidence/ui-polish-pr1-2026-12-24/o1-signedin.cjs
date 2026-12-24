// Codex review of 6e5dbf9 (P2) in the browser: an advisor signed in here (local dev sign-in, hosted mode with the test
// provider) who also shares through the connector gets the share-first step and its share control after a change.
// Fictional Okafor backup (version 1 approved), isolated *.localhost origin, fresh PGlite database, no model calls.
const { chromium } = require("playwright");
const crypto = require("node:crypto"), fs = require("node:fs"), path = require("node:path");
const O = process.env.ORIGIN ?? "http://pr1.localhost:3990";
const CB = "https://claude.ai/api/mcp/auth_callback";
const DIR = __dirname, OUT = path.join(DIR, "out");
const R = { checks: [], errors: [] };
const sq = (t) => String(t ?? "").replace(/\s+/g, " ").trim();
const check = (id, pass, detail) => { R.checks.push({ id, pass: !!pass, detail }); console.log(`${pass ? "PASS" : "FAIL"} ${id} ${JSON.stringify(detail ?? "").slice(0, 300)}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 } });
  let landed = null;
  await ctx.route("https://claude.ai/**", (r) => { landed = r.request().url(); return r.fulfill({ status: 200, contentType: "text/html", body: "<p>intercepted</p>" }); });
  const page = await ctx.newPage();
  page.setDefaultTimeout(30_000);
  page.on("dialog", (d) => d.accept());
  page.on("pageerror", (e) => R.errors.push(String(e.message).slice(0, 300)));
  const go = async (p) => { await page.goto(O + p); await page.waitForLoadState("networkidle").catch(() => {}); await sleep(1000); };
  const nextLabel = async () => sq(await page.getByTestId("next-label").first().innerText().catch(() => ""));
  const recheck = async () => { await page.evaluate(() => { dispatchEvent(new Event("focus")); document.dispatchEvent(new Event("visibilitychange")); }); await sleep(3000); };
  try {
    await go("/settings");
    await page.locator("[data-testid=backup-file]").setInputFiles(path.join(DIR, "okafor-repeat.json"));
    await page.locator("[data-testid=backup-preview]").waitFor();
    const other = page.locator("[data-testid=backup-other-client] input[type=checkbox]");
    if (await other.count()) await other.check();
    const firm = page.locator("[data-testid=backup-replace-firm]");
    if (await firm.count()) await firm.check();
    await page.locator("[data-testid=backup-replace]").click();
    await page.locator("[data-testid=backup-message]").waitFor();

    // Sign in here with the local dev sign-in (a test name, no credentials).
    await go("/engagement/proposal");
    const signed = await page.evaluate(async () => (await fetch("/api/auth/dev-signin", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ login: "test-advisor" }) })).json());
    const info = await page.evaluate(async () => (await fetch("/api/copilot")).json());
    check("signed in here (hosted, test provider)", signed?.user?.login === "test-advisor" && info?.hosted?.user?.login === "test-advisor", { signed: signed?.user, user: info?.hosted?.user, provider: info?.hosted?.provider });

    // Share through the connector (scripted client; real consent screen).
    const reg = await page.evaluate(async ([cb]) => (await fetch("/api/oauth/register", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ client_name: "Scripted MCP test client (stands in for Claude; PR 1 check)", redirect_uris: [cb] }) })).json(), [CB]);
    const verifier = crypto.randomBytes(32).toString("base64url"); const challenge = crypto.createHash("sha256").update(verifier).digest("base64url");
    await page.goto(`${O}/oauth/authorize?${new URLSearchParams({ response_type: "code", client_id: reg.client_id, redirect_uri: CB, state: crypto.randomBytes(8).toString("hex"), code_challenge: challenge, code_challenge_method: "S256", resource: `${O}/api/mcp` })}`);
    await page.getByTestId("connector-share").click();
    await page.waitForURL((u) => u.href.startsWith(CB));
    const code = new URL(landed).searchParams.get("code");
    await page.goto(O + "/engagement/proposal");
    const tok = await page.evaluate(async (f) => (await fetch("/api/oauth/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(f).toString() })).json(), { grant_type: "authorization_code", code, code_verifier: verifier, client_id: reg.client_id, redirect_uri: CB, resource: `${O}/api/mcp` });
    check("connector share created (token not kept)", !!tok.access_token);

    // Change a target after version 1's approval: Claude hasn't seen it.
    await go("/engagement/proposal");
    await page.getByTestId("prepare-edit-targets").click(); await sleep(1000);
    await page.getByLabel("Target weight for Fixed Income, percent").fill("34");
    await page.getByLabel("Target weight for Cash & Equivalents, percent").fill("6");
    await page.getByLabel("Target weight for Cash & Equivalents, percent").blur();
    await sleep(1000);
    await go("/engagement/proposal");
    await recheck();
    check("next step: Share the update with Claude, then approve version 2", (await nextLabel()) === "Share the update with Claude, then approve version 2", await nextLabel());
    const sc = page.getByTestId("share-control");
    check("the share control is on the screen for the signed-in advisor", (await sc.count()) >= 1);
    await page.getByTestId("next-go").click(); await sleep(800);
    await page.screenshot({ path: path.join(OUT, "desktop-o1-signed-in.png") });
    if (await sc.getByTestId("share-consent").count()) await sc.getByTestId("share-consent").check();
    await sc.getByTestId("proposal-primary").click(); await sleep(4000);
    await recheck();
    check("after sharing: next step reads Approve version 2", (await nextLabel()) === "Approve version 2", await nextLabel());
  } catch (e) {
    R.errors.push("RUN: " + String(e.message).slice(0, 400));
  }
  check("no page errors", R.errors.length === 0, R.errors);
  fs.writeFileSync(path.join(OUT, "o1-signed-in.json"), JSON.stringify(R, null, 1));
  await browser.close();
})();
