// Task 5 acceptance, round 2 (Codex's review of 58c81df): the fictional Okafor household through the implemented sharing workflow, on the local connector
// build (isolated *.localhost origin, disposable PostgreSQL database) with the labelled MCP test client standing in for
// Claude. No real Claude call. Usage: node run.cjs <outDir> <desktop|mobile>
const path = require("node:path");
const fs = require("node:fs");
const crypto = require("node:crypto");
const { chromium, devices } = require("playwright");
const { execFileSync } = require("node:child_process");
const DB = process.env.ACCEPT_DB ?? "postgres://stratovell_test@127.0.0.1:55432/stratovell_accept_t5";
const psql = (sql) => execFileSync("psql", [DB, "-Atc", sql], { encoding: "utf8" }).trim();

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
  check("R2-6. the consent page names the household from the household information", (await page.getByTestId("connector-engagement").innerText()).includes("Okafor Household"), (await page.getByTestId("connector-engagement").innerText()).split("\n")[1]);
  await shot(page, "consent-resolved");
  await share.click();
  await page.waitForURL((u) => u.host === "127.0.0.1:47999");
  await page.unroute("http://127.0.0.1:47999/**");
  const tok = await api("/api/oauth/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "authorization_code", code: new URL(landed).searchParams.get("code"), code_verifier: verifier, client_id: reg.body.client_id, redirect_uri: CB }).toString() });
  const token = tok.body.access_token;

  // 3. Update 1 is saved; the test client reads it; Stratovell shows the confirmed read, then the returned proposal.
  await page.goto(`${O}/copilot`);
  await waitState("saved");
  check("3. connection steps stay folded while a share is active", (await page.getByTestId("use-in-claude-steps").getAttribute("open")) === null);
  check("3. the connection row doesn't repeat the status", (await page.locator('[data-testid="use-in-claude-share"]').innerText()).includes("Shown above"));
  check("3. update 1 saved in Stratovell (server-confirmed)", /^Update 1 saved in Stratovell at/.test(await headline()), await headline());
  check("R2-6. Stratovell AI names the household", (await page.getByTestId("proposal-client").innerText()).includes("Okafor Household"), (await page.getByTestId("proposal-client").innerText()).slice(0, 60));
  const privacy = page.getByTestId("use-in-claude-data");
  const summary = (await privacy.locator("summary").innerText()).trim();
  check("R2-6. the privacy summary is one short line; the full list is on demand", summary.length <= 160 && (await privacy.locator("details").getAttribute("open")) === null && /Never shared:/.test(await privacy.locator("details").textContent()), summary);
  await shotC(page, "update-1-saved");
  const overview = await call(token, "get_portfolio_overview");
  const brief = JSON.parse(overview.texts[0]).client.client_brief;
  await call(token, "get_scope_overview");
  check("3. Claude's copy has the USD withdrawal and no conflict", JSON.stringify(brief).includes("USD") && revisionIn(overview.texts) === 1, { revision: revisionIn(overview.texts) });
  await page.reload();
  await waitState("retrieved");
  check("3. retrieval confirmed through the share", /^Claude retrieved update 1 at/.test(await headline()), await headline());
  await shotC(page, "update-1-retrieved");
  const p1 = await maintain(token, 1, "Keep today's mix for update 1");
  check("3. proposal for update 1 accepted", p1.isError === false, p1.texts.join(" ").slice(0, 120));
  await page.reload();
  await waitState("returned");
  check("3. Proposal returned for update 1", (await headline()) === "Proposal returned for update 1", await headline());
  await shotC(page, "proposal-1-returned");

  // 4. A change on Client objectives; the continue link leads to the one control.
  await page.goto(`${O}/client-objectives`);
  await page.locator("#dq-liquidity-amount").fill("150000");
  await page.locator("#dq-liquidity-amount").blur();
  await page.getByTestId("record-review").click();
  await page.getByTestId("continue-to-share").click();
  await page.waitForURL(/\/copilot\?share=.*&update=1/);
  const grantId = new URL(page.url()).searchParams.get("share");
  await waitState("changed");
  const shares = await page.locator('[data-testid="share-control"]').count();
  const shareButtons = await page.getByRole("button", { name: "Share the update", exact: true }).count();
  await page.waitForTimeout(2500); // let the page settle (the returned proposal also loads)
  const inView = await control().evaluate((el) => { const r = el.getBoundingClientRect(); return r.top >= -4 && r.top < window.innerHeight * 0.4; });
  check("4. the continue link lands on the share control", inView);
  check("4. one control, one Share button, Changes not yet shared", shares === 1 && shareButtons === 1 && (await headline()) === "Changes not yet shared", { shares, shareButtons });
  await shotC(page, "changes-not-yet-shared");

  // 5. Failed sharing, then retry. First the request never reaches the server (nothing saved). The retry reaches the
  //    server but its acknowledgement is lost. A second retry sends the same copy with the same key, so update 2 is saved once.
  let attempts = 0;
  await page.route("**/api/connector", async (r) => {
    const body = r.request().postDataJSON?.() ?? {};
    if (body.action === "update" && attempts < 2) {
      attempts++;
      if (attempts === 1) return r.abort("connectionrefused"); // never reaches the server
      const resp = await r.fetch({ url: RAW + "/api/connector", headers: { ...r.request().headers(), host: "connector.localhost:3976" } }); // the server saves it
      note("lost ack: server answered", { status: resp.status(), body: (await resp.text()).slice(0, 120) });
      return r.abort("connectionreset"); // ...but this tab never hears back
    }
    return r.continue();
  });
  await page.getByTestId("share-consent").check();
  await page.getByTestId("proposal-primary").click();
  await waitState("failed");
  const revAfterRefused = revisionIn((await call(token, "get_scope_overview")).texts);
  check("5. request that never arrived: Update failed. Retry, nothing saved", (await headline()) === "Update failed. Retry" && revAfterRefused === 1, { headline: await headline(), revision: revAfterRefused });
  await shotC(page, "update-failed-not-sent");
  await page.getByTestId("proposal-primary").click();
  while (attempts < 2) await page.waitForTimeout(50);
  await page.waitForTimeout(400);
  await waitState("failed");
  check("5. lost acknowledgement shows Update failed. Retry", (await headline()) === "Update failed. Retry", await page.getByTestId("share-notice").innerText());
  await shotC(page, "update-failed-retry");
  await page.reload();
  await waitState("failed");
  check("5. the failed copy survives a reload", (await headline()) === "Update failed. Retry");
  await page.getByTestId("proposal-primary").click();
  await waitState("saved");
  const rev2 = revisionIn((await call(token, "get_scope_overview")).texts);
  check("5. retry saved update 2 exactly once (no update 3)", /^Update 2 saved in Stratovell/.test(await headline()) && rev2 === 2, { headline: await headline(), revision: rev2 });
  await shotC(page, "update-2-saved-after-retry");
  await page.unroute("**/api/connector");

  // 6. Edits during submission stay unshared. The update request is held; meanwhile another tab changes the amount.
  await page.goto(`${O}/client-objectives`);
  await page.locator("#dq-liquidity-amount").fill("120000");
  await page.locator("#dq-liquidity-amount").blur();
  await page.getByTestId("record-review").click();
  await page.goto(`${O}/copilot`);
  await waitState("changed");
  let release;
  const held = new Promise((r) => (release = r));
  await page.route("**/api/connector", async (r) => {
    const body = r.request().postDataJSON?.() ?? {};
    if (body.action === "update") await held;
    return r.continue();
  });
  await page.getByTestId("share-consent").check();
  await page.getByTestId("proposal-primary").click();
  await waitState("sending");
  check("6. Sending update 3", (await headline()) === "Sending update 3", await headline());
  await shotC(page, "sending-update-3");
  const other = await ctx.newPage();
  await other.goto(`${O}/client-objectives`);
  await other.locator("#dq-liquidity-amount").fill("99000");
  await other.locator("#dq-liquidity-amount").blur();
  await other.getByRole("button", { name: /Record (advisor )?review/ }).first().click().catch(() => other.getByTestId("record-review").click());
  await other.waitForTimeout(500);
  await other.close();
  release();
  await page.bringToFront();
  await page.waitForTimeout(800);
  await page.reload();
  await waitState("changed");
  const b3 = JSON.stringify(JSON.parse((await call(token, "get_portfolio_overview")).texts[0]).client.client_brief);
  note("brief 3 liquidity", (b3.match(/.{0,80}[Ww]ithdraw.{0,120}/) ?? [b3.slice(0, 300)])[0]);
  check("6. update 3 holds the authorized 120,000; the 99,000 edit is Changes not yet shared", b3.includes("USD 120,000") && !b3.includes("99,000") && (await headline()) === "Changes not yet shared", { headline: await headline() });
  await shotC(page, "edit-during-send-unshared");
  await page.unroute("**/api/connector");

  // 7. A stale proposal: the test client proposes for update 2 while update 3 is the latest. Refused, with recovery.
  const stale = await maintain(token, 2, "Keep today's mix (for an older update)");
  check("7. stale proposal refused with what to do next", stale.isError === true && /update 3/.test(stale.texts.join(" ")), stale.texts.join(" ").slice(0, 220));
  await page.reload();
  await page.getByTestId("share-control").waitFor();
  const timeline = page.getByTestId("share-timeline");
  await timeline.locator("summary").click();
  const lines = await timeline.locator("li").allInnerTexts();
  check("7. the refusal is in the history", lines.some((l) => /older update was refused/.test(l)), lines.slice(0, 3));
  await shotC(page, "stale-refused-history");

  // 8. Historical proposals stay unchanged: update 1's returned proposal stays in the history as returned for update 1.
  check("8. Proposal returned for update 1 stays in the history", lines.some((l) => /^Proposal returned for update 1/.test(l)), lines.filter((l) => /Proposal/.test(l)));
  note("history lines", lines);

  // The share control on the final screen, full page.
  await shot(page, "final-full", { fullPage: true });

  // R2-1. Consent covers the exact copy: another tab changes the amount after the tick; the tick clears and Share is off.
  await page.goto(`${O}/copilot`);
  await waitState("changed"); // the 99,000 edit from step 6 is not yet shared
  await page.getByTestId("share-consent").check();
  check("R2-1. ticked: Share is enabled", await page.getByTestId("proposal-primary").isEnabled());
  const tab2 = await ctx.newPage();
  await tab2.goto(`${O}/client-objectives`);
  await tab2.locator("#dq-liquidity-amount").fill("88000");
  await tab2.locator("#dq-liquidity-amount").blur();
  await tab2.getByTestId("record-review").click();
  await tab2.waitForTimeout(600);
  await tab2.close();
  await page.bringToFront();
  await page.getByTestId("share-consent-stale").waitFor();
  check("R2-1. another tab's edit clears the tick and disables Share", !(await page.getByTestId("share-consent").isChecked()) && (await page.getByTestId("proposal-primary").isDisabled()), await page.getByTestId("share-consent-stale").innerText());
  await shotC(page, "r2-consent-cleared-by-other-tab");
  await page.getByTestId("share-consent").check();
  await page.getByTestId("proposal-primary").click();
  await waitState("saved");
  const b4 = JSON.stringify(JSON.parse((await call(token, "get_portfolio_overview")).texts[0]).client.client_brief);
  check("R2-1. confirmed again: Claude receives the reviewed 88,000 as update 4", b4.includes("USD 88,000") && /^Update 4 saved in Stratovell/.test(await headline()), await headline());

  // R2-3a. A status request that fails reads as Unable to check, never as stopped; Check again recovers.
  await page.reload();
  await waitState("retrieved");
  await page.route("**/api/connector", async (r) => ((r.request().postDataJSON?.() ?? {}).action === "list" ? r.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ error: "unavailable", code: "unavailable", retryable: true }) }) : r.continue()));
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await waitState("unchecked");
  check("R2-3. a failed check: Unable to check sharing status, not stopped", (await headline()) === "Unable to check sharing status" && !/Sharing stopped/.test(await page.getByTestId("proposal-start").innerText().catch(() => "")), await headline());
  await shotC(page, "r2-unable-to-check");
  await page.reload();
  await page.getByTestId("share-check-again").waitFor({ timeout: 10_000 }).catch(async (e) => {
    await shot(page, "debug-after-reload", { fullPage: true });
    note("debug proposal-start", (await page.getByTestId("proposal-start").innerText().catch(() => "none")).slice(0, 600));
    note("debug step", await page.getByTestId("proposal-start").getAttribute("data-step").catch(() => "none"));
    throw e;
  });
  check("R2-3. a failed first check after a reload also reads Unable to check", (await page.getByTestId("share-headline").first().innerText()) === "Unable to check sharing status");
  await shot(page, "r2-unable-to-check-after-reload");
  await page.unroute("**/api/connector");
  await page.getByTestId("share-check-again").click();
  await waitState("retrieved");
  check("R2-3. Check again shows the confirmed status", /^Claude retrieved update 4/.test(await headline()), await headline());

  // R2-3b. An outdated status answer arriving late doesn't move the status back.
  let heldList = null;
  let holdNext = true;
  await page.route("**/api/connector", async (r) => {
    const body = r.request().postDataJSON?.() ?? {};
    if (body.action === "list" && holdNext) {
      holdNext = false;
      const resp = await r.fetch({ url: RAW + "/api/connector", headers: { ...r.request().headers(), host: "connector.localhost:3976" } });
      const text = await resp.text();
      await new Promise((res) => (heldList = res));
      return r.fulfill({ status: resp.status(), contentType: "application/json", body: text });
    }
    return r.continue();
  });
  await page.evaluate(() => window.dispatchEvent(new Event("focus"))); // answered now (retrieved), delivered late
  while (!heldList) await page.waitForTimeout(50);
  await call(token, "get_scope_overview");
  const p4 = await maintain(token, 4, "Keep today's mix for update 4");
  check("R2-3. proposal for update 4 accepted", p4.isError === false, p4.texts.join(" ").slice(0, 120));
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await waitState("returned");
  heldList();
  await page.waitForTimeout(800);
  check("R2-3. the late, older answer is ignored: still Proposal returned for update 4", (await state()) === "returned" && (await headline()) === "Proposal returned for update 4", await headline());
  await page.unroute("**/api/connector");

  // R2-6. The opened draft says which update it was returned for; a draft from before tracking says it isn't tied to one.
  await page.goto(`${O}/copilot?share=${encodeURIComponent(grantId)}`);
  await page.getByTestId("draft-provenance").waitFor();
  check("R2-6. a verified draft names its update", (await page.getByTestId("draft-provenance").innerText()) === "Returned for update 4.", await page.getByTestId("draft-provenance").innerText());
  psql(`update stratovell_connector_grants set draft_revision = null where id = '${grantId.replace(/'/g, "")}'`);
  note("db after", psql(`select draft is not null, draft_revision, revision from stratovell_connector_grants where id = '${grantId.replace(/'/g, "")}'`));
  await page.reload();
  await page.getByTestId("draft-provenance").waitFor({ timeout: 15_000 }).catch(async (e) => {
    await shot(page, "debug-historical", { fullPage: true });
    throw e;
  });
  const hist = await page.getByTestId("draft-provenance").innerText();
  check("R2-6. a historical draft opens with its historical provenance", hist === "Returned before Stratovell tracked updates, so it isn't tied to one. Check it against the current answers.", hist);
  await page.evaluate(() => { document.querySelector('[data-testid="draft-provenance"]').scrollIntoView({ block: "start" }); window.scrollBy(0, -96); });
  await shot(page, "r2-historical-draft");
  await page.goto(`${O}/copilot`);
  await waitState("returned");
  check("R2-6. the share control says the proposal predates update tracking", (await headline()) === "Proposal returned before update tracking", await headline());
  await shotC(page, "r2-historical-status");

  // R2-4. Stop sharing removes the share's waiting copies (a failed update left one).
  await page.goto(`${O}/client-objectives`);
  await page.locator("#dq-liquidity-amount").fill("77000");
  await page.locator("#dq-liquidity-amount").blur();
  await page.getByTestId("record-review").click();
  await page.goto(`${O}/copilot`);
  await waitState("changed");
  await page.route("**/api/connector", (r) => ((r.request().postDataJSON?.() ?? {}).action === "update" ? r.abort("connectionrefused") : r.continue()));
  await page.getByTestId("share-consent").check();
  await page.getByTestId("proposal-primary").click();
  await waitState("failed");
  await page.unroute("**/api/connector");
  const outbox = () => page.evaluate((id) => Object.keys(localStorage).filter((k) => k.startsWith(`stratovell-share-outbox:${id}:`)).length, grantId);
  const before = await outbox();
  await page.getByTestId("use-in-claude-stop").first().click();
  await page.waitForFunction(() => !document.querySelector('[data-testid="share-control"]'));
  await page.waitForTimeout(500);
  const after = await outbox();
  const marker = await page.evaluate((id) => localStorage.getItem(`stratovell-share-ended:${id}`), grantId);
  check("R2-4. Stop sharing removes the waiting copy and marks the share ended", before === 1 && after === 0 && !!marker, { before, after, marker });
  await shot(page, "r2-stopped-outbox-cleared");
  fs.writeFileSync(path.join(OUT, `${P}-results.json`), JSON.stringify(results, null, 1));
  fs.writeFileSync(path.join(OUT, `${P}-log.txt`), log.join("\n") + "\n");
  await browser.close();
  process.exit(results.every((r) => r.pass) ? 0 : 1);
})().catch(async (e) => {
  note("FAILED", e.message.slice(0, 600));
  fs.writeFileSync(path.join(OUT, `${P}-results.json`), JSON.stringify(results, null, 1));
  fs.writeFileSync(path.join(OUT, `${P}-log.txt`), log.join("\n") + "\n");
  process.exit(2);
});
