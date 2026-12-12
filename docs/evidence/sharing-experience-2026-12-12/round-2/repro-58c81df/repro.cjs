// Codex's review of 58c81df: reproduce the browser-side findings on the 58c81df build. Based on the Task 5 acceptance: the fictional Okafor household through the implemented sharing workflow, on the local connector
// build (isolated *.localhost origin, disposable PostgreSQL database) with the labelled MCP test client standing in for
// Claude. No real Claude call. Usage: node run.cjs <outDir> <desktop|mobile>
const path = require("node:path");
const fs = require("node:fs");
const crypto = require("node:crypto");
const { chromium, devices } = require("playwright");

const [OUT, DEVICE = "desktop"] = process.argv.slice(2);
fs.mkdirSync(OUT, { recursive: true });
const O = "http://connector.localhost:3976";
const RAW = "http://127.0.0.1:3976";
const CB = "http://127.0.0.1:47999/callback";
const PDF = path.join(__dirname, "..", "okafor-pdfs", "okafor-joint-brokerage-2026-11-30.pdf");
const P = DEVICE === "mobile" ? "m" : "d";
const results = [];
const log = [];
const note = (s, d = "") => {
  const line = `${new Date().toISOString().slice(11, 19)} ${s}${d ? "  " + (typeof d === "string" ? d : JSON.stringify(d)) : ""}`;
  log.push(line);
  console.log(line);
};
const check = (name, pass, detail = "") => {
  results.push({ device: DEVICE, name, pass: !!pass, detail: typeof detail === "string" ? detail : JSON.stringify(detail) });
  note(`${pass ? "PASS" : "FAIL"} ${name}`, detail);
};
let n = 0;
const frame = (page) => page.evaluate(() => { const el = document.querySelector('[data-testid="share-control"]'); if (el) { el.scrollIntoView({ block: "start" }); window.scrollBy(0, -72); } });
const shotC = async (page, name) => { await frame(page); return shot(page, name); };
const shot = (page, name, opts = {}) => page.screenshot({ path: path.join(OUT, `${P}-${String(++n).padStart(2, "0")}-${name}.png`), ...opts });

const api = async (p, init = {}) => {
  const r = await fetch(RAW + p, init);
  const text = await r.text();
  let body = null;
  try { body = JSON.parse(text); } catch {}
  return { status: r.status, body, text };
};
let rpc = 0;
const call = async (token, name, args = {}) => {
  const r = await api("/api/mcp", { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, body: JSON.stringify({ jsonrpc: "2.0", id: ++rpc, method: "tools/call", params: { name, arguments: args } }) });
  return { status: r.status, isError: r.body?.result?.isError, texts: (r.body?.result?.content ?? []).map((c) => c.text) };
};
const revisionIn = (texts) => Number((texts.join("\n").match(/share revision: (\d+)/) ?? [])[1]);

/** The test client's fixed rule (not analysis): keep today's mix. Named for the revision it read. */
const maintain = (token, rev, headline) =>
  call(token, "propose_allocation", {
    share_revision: rev,
    outcome: "maintain_current_mix",
    headline,
    rationale: "Test client (not Claude): a fixed rule keeps today's mix; it stands in for Claude in this acceptance run.",
    client_basis: [{ question: "liquidity", supports: "The planned withdrawal is small next to the cash on hand." }],
  });

(async () => {
  const browser = await chromium.launch();
  const opts = DEVICE === "mobile" ? { ...devices["iPhone 13"] } : { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 };
  const ctx = await browser.newContext(opts);
  await ctx.grantPermissions(["clipboard-read", "clipboard-write"], { origin: O });
  await ctx.route("https://claude.ai/**", (r) => r.fulfill({ status: 200, contentType: "text/html", body: "<p>Claude (intercepted in this test)</p>" }));
  const page = await ctx.newPage();
  page.setDefaultTimeout(30_000);
  page.on("dialog", (d) => d.accept());
  page.on("pageerror", (e) => note("PAGEERROR", e.message.slice(0, 300)));
  const q = (id) => page.locator(`section[data-question="${id}"]`);
  const choose = (id, name) => q(id).getByRole("button", { name, exact: true }).click();
  const control = () => page.getByTestId("share-control");
  const state = () => control().getAttribute("data-state");
  const headline = () => page.getByTestId("share-headline").innerText();
  const waitState = (s) => page.locator(`[data-testid="share-control"][data-state="${s}"]`).waitFor();

  // 1. Onboarding: the Okafor statement, then goals with a withdrawal amount but no currency, and holdings to keep while
  //    reducing concentration.
  await page.goto(`${O}/`);
  await page.getByTestId("upload-statements").click();
  await page.waitForURL((u) => u.pathname === "/onboarding");
  await page.getByTestId("household-name").fill("Okafor Household");
  await page.getByTestId("statement-file").setInputFiles(PDF);
  await page.getByTestId("commit-statement").click();
  await page.getByTestId("statement-added").waitFor();
  await page.getByTestId("continue-to-goals").click();
  await page.waitForURL(/\/onboarding\/goals$/);
  await q("objectives").getByRole("button", { name: "Grow wealth", exact: true }).first().click();
  await q("objectives").getByRole("button", { name: "Reduce concentration", exact: true }).last().click();
  await page.locator("#dq-timeHorizon-years").fill("15");
  await page.locator("#dq-timeHorizon-years").blur();
  await choose("liquidity", "Planned withdrawal");
  await page.locator("#dq-liquidity-amount").fill("15000");
  await page.locator("#dq-liquidity-amount").blur();
  await choose("liquidity", "Within 1 year");
  await choose("income", "No income needed");
  await choose("lossWillingness", "Moderate");
  await choose("lossAbility", "Moderate");
  await choose("taxSensitivity", "High");
  await page.locator("#dq-securitiesToRetain-list").fill("Apple Inc., NVIDIA Corporation, Microsoft Corporation");
  await page.locator("#dq-securitiesToRetain-list").blur();
  await choose("restrictedInvestments", "None");
  await choose("otherConstraints", "None");
  await page.getByTestId("record-review").click();
  note("goals", await page.getByTestId("goals-status").innerText());

  // 2. The test client asks to connect. The consent page runs the pre-share checks: Share stays disabled until the
  //    currency is chosen and the conflict is resolved, both in place.
  const reg = await api("/api/oauth/register", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ client_name: "Fictional MCP test client", redirect_uris: [CB] }) });
  const verifier = crypto.randomBytes(32).toString("base64url");
  const challenge = crypto.createHash("sha256").update(verifier).digest("base64url");
  let landed = null;
  await page.route("http://127.0.0.1:47999/**", (r) => { landed = r.request().url(); return r.fulfill({ status: 200, contentType: "text/html", body: "<p>Test client callback</p>" }); });
  await page.goto(`${O}/oauth/authorize?${new URLSearchParams({ response_type: "code", client_id: reg.body.client_id, redirect_uri: CB, state: "s", code_challenge: challenge, code_challenge_method: "S256", resource: `${O}/api/mcp` })}`);
  const share = page.getByTestId("connector-share");
  await share.waitFor();
  const ccy = page.locator('[data-testid="check-w_ccy"]');
  const conflict = page.locator('[data-testid="check-retain_conflict"]');
  check("1. missing withdrawal currency is required before the first share", (await ccy.getAttribute("data-level")) === "required" && (await share.isDisabled()), await ccy.innerText().catch(() => "absent"));
  check("2. the keep-versus-concentration conflict is required", (await conflict.getAttribute("data-level")) === "required", (await conflict.innerText()).split("\n")[0]);
  await page.getByTestId("share-checks-required").scrollIntoViewIfNeeded();
  await shot(page, "consent-required-items");
  await page.getByTestId("fix-withdrawal-currency").selectOption("USD");
  await conflict.getByRole("button", { name: "Stop reducing concentration" }).click();
  await page.locator('[data-testid="check-w_ccy"]').waitFor({ state: "detached" });
  await page.locator('[data-testid="check-retain_conflict"]').waitFor({ state: "detached" });
  check("2. both resolved inline; Share is enabled", (await page.getByTestId("share-checks-required").count()) === 0 && (await share.isEnabled()));
  await shot(page, "consent-resolved");
  await share.click();
  await page.waitForURL((u) => u.host === "127.0.0.1:47999");
  await page.unroute("http://127.0.0.1:47999/**");
  const tok = await api("/api/oauth/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "authorization_code", code: new URL(landed).searchParams.get("code"), code_verifier: verifier, client_id: reg.body.client_id, redirect_uri: CB }).toString() });
  const token = tok.body.access_token;


  const { execFileSync } = require("node:child_process");
  const psql = (q) => execFileSync("psql", ["postgres://stratovell_test@127.0.0.1:55432/stratovell_accept_t5", "-Atc", q]).toString().trim();
  const grantId = new URL(landed).searchParams.get("code") ? psql("select id from stratovell_connector_grants order by created_at desc limit 1") : null;
  note("grant", grantId);
  const editAmount = async (pg, amount) => {
    await pg.goto(`${O}/client-objectives`);
    await pg.locator("#dq-liquidity-amount").fill(String(amount));
    await pg.locator("#dq-liquidity-amount").blur();
    await pg.getByTestId("record-review").click();
    await pg.waitForTimeout(400);
  };
  const otherTab = async (fn) => { const pg = await ctx.newPage(); await fn(pg); await pg.close(); };
  const liquidityShared = async () => {
    const o = await call(token, "get_portfolio_overview");
    const b = JSON.stringify(JSON.parse(o.texts[0]).client.client_brief);
    return { revision: revisionIn(o.texts), liquidity: (b.match(/Planned withdrawal: [^"]*/) ?? [""])[0] };
  };

  // F1. Consent is a bare tick: another tab changes what would be sent after the advisor ticked it.
  await editAmount(page, 150000);
  await page.goto(`${O}/copilot`);
  await waitState("changed");
  await page.getByTestId("share-preview-details").locator("summary").first().click();
  const reviewed = await page.getByTestId("share-preview-details").innerText();
  await page.getByTestId("share-consent").check();
  await otherTab((pg) => editAmount(pg, 99000));
  await page.bringToFront();
  await page.waitForTimeout(1500);
  const stillTicked = await page.getByTestId("share-consent").isChecked().catch(() => null);
  const canShare = await page.getByTestId("proposal-primary").isEnabled().catch(() => null);
  note("F1 reviewed preview mentions 150,000", reviewed.includes("150,000"));
  check("F1 repro: consent still ticked after another tab changed the copy", stillTicked === true, { stillTicked, canShare });
  if (canShare) {
    await page.getByTestId("proposal-primary").click();
    await waitState("saved");
    const s = await liquidityShared();
    check("F1 repro: Share sent the other tab's 99,000 without fresh confirmation", /99,000/.test(s.liquidity), s);
  }
  await shotC(page, "f1-after");

  // F3a. A status response that arrives late moves the status backwards.
  let hold = "arm";
  let release;
  const gate = new Promise((r) => (release = r));
  await page.route("**/api/connector", async (r) => {
    const body = r.request().postDataJSON?.() ?? {};
    if (body.action === "list" && hold === "arm") {
      hold = "held";
      const resp = await r.fetch({ url: RAW + "/api/connector", headers: { ...r.request().headers(), host: "connector.localhost:3976" } });
      const text = await resp.text();
      note("F3a held list answered with", (text.match(/"revision":\d+/) ?? [""])[0]);
      await gate;
      return r.fulfill({ status: resp.status(), headers: resp.headers(), body: text });
    }
    return r.continue();
  });
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await page.waitForTimeout(800);
  await otherTab((pg) => editAmount(pg, 120000));
  await page.bringToFront();
  await waitState("changed");
  await page.getByTestId("share-consent").check();
  await page.getByTestId("proposal-primary").click();
  await waitState("saved");
  const before = await headline();
  release();
  await page.waitForTimeout(1500);
  const after = await headline();
  check("F3a repro: a late status response moved the status backwards", before !== after, { before, after });
  await shotC(page, "f3a-backwards");
  await page.unroute("**/api/connector");
  await page.reload();
  await page.getByTestId("share-control").waitFor();

  // F3b. A failed status request reads as an ended share (review link open).
  await page.goto(`${O}/copilot?share=${grantId}`);
  await page.getByTestId("share-control").waitFor();
  await page.route("**/api/connector", async (r) => ((r.request().postDataJSON?.() ?? {}).action === "list" ? r.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ error: "unavailable", code: "unavailable", retryable: true }) }) : r.continue()));
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await page.waitForTimeout(1500);
  const step = await page.getByTestId("proposal-step").innerText();
  check("F3b repro: a failed status request shows Sharing expired or stopped", /Sharing expired or stopped/.test(step), step.split("\n").slice(0, 2));
  await shot(page, "f3b-failed-check");
  await page.unroute("**/api/connector");

  // F6. A draft saved before update tracking (draft_revision null, as migration 0003 leaves such rows).
  await page.goto(`${O}/copilot`);
  await page.getByTestId("share-control").waitFor();
  const rev = (await liquidityShared()).revision;
  await call(token, "get_scope_overview");
  const p = await maintain(token, rev, "Keep today's mix");
  note("proposal", p.isError === false);
  psql(`update stratovell_connector_grants set draft_revision = null where id = '${grantId}'`);
  await page.goto(`${O}/copilot?share=${grantId}`);
  await page.getByTestId("allocation-review").waitFor();
  const label = await page.getByTestId("draft-provenance").count();
  const step6 = (await page.getByTestId("proposal-step").innerText().catch(() => "")).split("\n")[0];
  check("F6 repro: the opened historical draft carries no provenance label", label === 0, { step: step6 });
  await page.getByTestId("allocation-review").scrollIntoViewIfNeeded();
  await shot(page, "f6-historical-draft");

  // F4. Stopping a share leaves its pending update in this browser.
  await page.goto(`${O}/copilot`);
  await otherTab((pg) => editAmount(pg, 130000));
  await page.bringToFront();
  await page.reload();
  await waitState("changed");
  await page.route("**/api/connector", (r) => ((r.request().postDataJSON?.() ?? {}).action === "update" ? r.abort("connectionrefused") : r.continue()));
  await page.getByTestId("share-consent").check();
  await page.getByTestId("proposal-primary").click();
  await waitState("failed");
  await page.unroute("**/api/connector");
  const outboxBefore = await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("stratovell-share-outbox:")));
  await page.getByTestId("use-in-claude-stop").first().click();
  await page.waitForTimeout(1500);
  const outboxAfter = await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("stratovell-share-outbox:")));
  check("F4 repro: the stopped share's pending update stays in this browser", outboxAfter.length > 0, { outboxBefore, outboxAfter });

  // Display: the consent page and header name; the privacy paragraph's length.
  const words = (await page.getByTestId("use-in-claude-data").innerText().catch(() => "")).split(/\s+/).length;
  check("Display repro: the privacy summary is always shown in full", words > 25, { words });

  fs.writeFileSync(path.join(OUT, `${P}-results.json`), JSON.stringify(results, null, 1));
  fs.writeFileSync(path.join(OUT, `${P}-log.txt`), log.join("\n") + "\n");
  await browser.close();
})().catch(async (e) => {
  note("FAILED", e.message.slice(0, 600));
  fs.writeFileSync(path.join(OUT, `${P}-results.json`), JSON.stringify(results, null, 1));
  fs.writeFileSync(path.join(OUT, `${P}-log.txt`), log.join("\n") + "\n");
  process.exit(2);
});
