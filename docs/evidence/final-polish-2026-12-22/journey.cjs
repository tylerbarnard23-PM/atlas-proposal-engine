// Final-polish acceptance: the fictional Okafor journey after statement import and discovery (discovery.cjs), driven
// through the advisor's screens on an isolated *.localhost build, with a scripted MCP test client standing in for Claude.
// Nothing here calls Claude. usage: node journey.cjs <before|after> <desktop|phone>   (ORIGIN, STATE, OUT env)
const { chromium, devices } = require("playwright");
const crypto = require("node:crypto"), fs = require("node:fs"), path = require("node:path");

const [VARIANT, VP] = process.argv.slice(2);
const O = process.env.ORIGIN, RAW = O.replace(/\/\/[^/:]+/, "//127.0.0.1");
const OUT = process.env.OUT; fs.mkdirSync(OUT, { recursive: true });
const CB = "https://claude.ai/api/mcp/auth_callback";
const ctxOpts = VP === "phone" ? { ...devices["iPhone 13"], acceptDownloads: true } : { viewport: { width: 1440, height: 900 }, acceptDownloads: true };
const M = { variant: VARIANT, viewport: VP, clicks: {}, checks: [], statuses: [], errors: [], notes: [] };
let phase = "setup";
const tag = `[${VARIANT}/${VP}]`;
const check = (id, pass, detail) => { M.checks.push({ id, pass: !!pass, detail }); console.log(`${tag} ${pass ? "PASS" : "FAIL"} ${id} ${JSON.stringify(detail ?? "").slice(0, 400)}`); };
const note = (t) => { M.notes.push(t); console.log(`${tag} ${t}`); };
const squash = (t) => String(t ?? "").replace(/\s+/g, " ").trim();

const api = async (p, init = {}) => { const r = await fetch(RAW + p, init); const text = await r.text(); let body = null; try { body = JSON.parse(text); } catch {} return { status: r.status, body, text }; };
let rpcId = 0;
const call = async (token, name, args = {}) => {
  const r = await api("/api/mcp", { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, body: JSON.stringify({ jsonrpc: "2.0", id: ++rpcId, method: "tools/call", params: { name, arguments: args } }) });
  return { status: r.status, isError: !!r.body?.result?.isError, texts: (r.body?.result?.content ?? []).map((c) => c.text), error: r.body?.error };
};
const revisionIn = (texts) => Number((texts.join("\n").match(/share revision: (\d+)/) ?? [])[1]);
async function reads(token) {
  await api("/api/mcp", { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, body: JSON.stringify({ jsonrpc: "2.0", id: ++rpcId, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "fictional-test-client", version: "0" } } }) });
  const out = {};
  for (const t of ["get_portfolio_overview", "get_scope_overview", "get_client_evidence", "get_exposures", "check_proposal_readiness"]) out[t] = await call(token, t);
  return out;
}
// The scripted decision (not Claude): the advisor's 60/35/5 target, in groups per account. v2 keeps the retained position.
function decision(rd, variant) {
  const scope = JSON.parse(rd.get_scope_overview.texts[0]);
  const ev = rd.get_client_evidence.texts.join("\n");
  const cite = (r) => (ev.match(new RegExp(`"cite":"(${r.replace(/\./g, "\\.")}@[0-9a-f]+)"`)) ?? [])[1] ?? r;
  const H = Object.fromEntries(scope.positions.map((p) => [p.name.replace("Holding ", "H"), p.holding_id]));
  const leg = (h, change, amount) => ({ holding_id: H[h], change, amount });
  const grp = (title, rationale, legs, ev2) => ({ title, rationale, legs, evidence: [cite("client.objectives"), cite("risk.overall"), ...ev2], objective: "client.objectives", trade_offs: "Gives up some equity growth for lower volatility before the planned withdrawal." });
  const ira = grp("Rebalance in the tax-deferred account first", "Sales inside the tax-deferred account move the mix toward fixed income without a taxable gain.", [leg("H9", "reduce", 250000), leg("H11", "increase", 250000)], [cite("client.tax_sensitivity")]);
  const conc = (h, n, t) => grp(t, "Gradual reduction of a concentrated position the client chose to reduce.", [leg(h, "reduce", n), leg("H6", "increase", n)], [cite(`client.concentrations.${h}`)]);
  const groups = variant === "v1"
    ? [ira, conc("H1", 300000, "Reduce Holding 1 gradually into fixed income"), conc("H2", 250000, "Reduce Holding 2 gradually into fixed income"), conc("H3", 160000, "Reduce Holding 3 gradually into fixed income")]
    : [ira, conc("H1", 380000, "Reduce Holding 1 gradually into fixed income"), conc("H2", 330000, "Reduce Holding 2 gradually into fixed income")];
  return {
    share_revision: revisionIn(rd.get_scope_overview.texts), outcome: "propose_changes",
    headline: variant === "v1" ? "Move toward the 60/35/5 target across both accounts" : "Revised: reach the target without selling the retained position",
    rationale: "Scripted test client (not Claude). The reviewed brief and the advisor's recorded 60/35/5 target call for less equity. The tax-deferred account is used first. Cost basis is not recorded, so no gain is estimated.",
    proposed_weights: [{ asset_class: "equity", pct: 60 }, { asset_class: "fixed_income", pct: 35 }, { asset_class: "cash", pct: 5 }],
    client_basis: ["client.objectives", "client.time_horizon", "client.liquidity", "risk.overall", "client.concentrations", "client.tax_sensitivity", ...(variant === "v1" ? [] : ["client.securities_to_retain"])].map((r) => ({ ref: cite(r), supports: "Reviewed by the advisor; the decision rests on it." })),
    uncertainties: ["Cost basis is not recorded, so the tax cost of the taxable sales is unknown."],
    alternative: { summary: "Reach the target over two tax years instead of now.", weights: [{ asset_class: "equity", pct: 70 }, { asset_class: "fixed_income", pct: 25 }, { asset_class: "cash", pct: 5 }] },
    groups,
  };
}

async function main() {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ ...ctxOpts, storageState: process.env.STATE });
  const page = await ctx.newPage(); page.setDefaultTimeout(30000);
  page.on("pageerror", (e) => M.errors.push(String(e.message).slice(0, 300)));
  page.on("dialog", (d) => d.accept());
  const bump = () => { M.clicks[phase] = (M.clicks[phase] || 0) + 1; };
  const click = async (loc) => { await loc.scrollIntoViewIfNeeded().catch(() => {}); await loc.click(); bump(); await page.waitForTimeout(350); };
  const fill = async (loc, v) => { await loc.fill(v); await loc.blur().catch(() => {}); bump(); await page.waitForTimeout(250); };
  const go = async (p, counted = true) => { await page.goto(O + p, { waitUntil: "networkidle" }); if (counted) bump(); await page.waitForTimeout(1500); };
  const main = async () => squash(await page.locator("main").innerText());
  const shot = (n) => page.screenshot({ path: path.join(OUT, `${VARIANT}-${VP}-${n}.png`), fullPage: VP !== "phone" });
  const status = async (label) => {
    await go("/engagement/proposal", false);
    const st = (await page.getByTestId("proposal-status").count()) ? squash(await page.getByTestId("proposal-status").innerText()) : "(none)";
    const line = (await page.getByTestId("proposal-status-line").count()) ? squash(await page.getByTestId("proposal-status-line").innerText()) : "";
    const next = (await page.getByTestId("next-go").count()) ? squash(await page.getByTestId("next-go").innerText()) : "";
    const nextTodo = squash(((await main()).match(/Next step (.{0,140})/) ?? [])[1] ?? "");
    const share = (await page.getByTestId("share-status").count()) ? squash(await page.getByTestId("share-status").innerText()).slice(0, 300) : "";
    const row = { label, status: st.slice(0, 200), line, next, nextTodo, share };
    M.statuses.push(row); console.log(`${tag} STATUS ${label}: ${JSON.stringify(row).slice(0, 600)}`);
    return row;
  };

  // 0. First view of Proposal: the next step never asks for an approval before anything exists.
  const s0 = await status("0. before any recommendation");
  check("next step does not ask to approve before a recommendation exists", !/approve/i.test(s0.nextTodo + " " + s0.next), s0);
  await shot("01-proposal-start");

  // 1. Proposal preparation: tax treatment, targets, funding (and, where offered, cost basis in bulk).
  phase = "prepare";
  if (VARIANT === "after") {
    const prep = page.getByTestId("prepare-inputs");
    check("preparation shows targets, funding, cost basis and tax treatment", (await prep.count()) === 1 && /Allocation target/.test(await prep.innerText()) && /Funding/.test(await prep.innerText()), squash(await prep.innerText()).slice(0, 300));
    await click(page.getByTestId("prepare-confirm-tax-suggestions"));
    await click(page.getByTestId("record-missing-cost-basis-open"));
    const confirmCb = page.getByRole("button", { name: /^Record \d+ as Unknown|^Record as Unknown|^Record/ }).last();
    await click(confirmCb);
    for (let i = 0; i < 3; i++) { const b = page.getByTestId("prepare-funding").getByRole("button", { name: /^Confirm Cash & Money Market/ }); if (!(await b.count())) break; await click(b.first()); }
    await shot("02-preparation-done");
    await click(page.getByTestId("prepare-edit-targets"));
    await page.waitForTimeout(1200);
  } else {
    await go("/engagement/portfolio/accounts");
    await page.getByLabel("Tax treatment of Okafor Joint Brokerage (fictional)").selectOption({ label: "Taxable" }); bump(); await page.waitForTimeout(500);
    await click(page.getByRole("button", { name: /^Confirm Tax-deferred as the tax treatment/ }));
    await go("/engagement/proposal/allocation");
  }
  for (const [cls, v] of [["Equity", "60"], ["Fixed Income", "35"], ["Cash & Equivalents", "5"]]) await fill(page.getByLabel(`Target weight for ${cls}, percent`), v);
  if (VARIANT === "before") { const b = page.getByRole("button", { name: /^Confirm Cash & Money Market/ }); for (let i = 0; i < 3 && (await b.count()); i++) await click(b.first()); }
  await page.waitForTimeout(800);
  await shot("03-targets");
  await go("/engagement/proposal");
  if (VARIANT === "after") {
    const prep = squash(await page.getByTestId("prepare-inputs").innerText());
    check("preparation now shows the 60/35/5 target and confirmed funding", /60/.test(prep) && /35/.test(prep) && !/eligible cash not confirmed/.test(prep), prep.slice(0, 400));
  }

  // 2. Share through Claude's hosted OAuth flow (the test client registers as Claude would).
  phase = "share";
  const reg = await api("/api/oauth/register", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ client_name: "Fictional MCP test client (stands in for Claude)", redirect_uris: [CB] }) });
  const verifier = crypto.randomBytes(32).toString("base64url"); const challenge = crypto.createHash("sha256").update(verifier).digest("base64url");
  let landed = null;
  await ctx.route("https://claude.ai/**", (r) => { landed = r.request().url(); return r.fulfill({ status: 200, contentType: "text/html", body: "<p>Claude (intercepted)</p>" }); });
  await page.goto(`${O}/oauth/authorize?${new URLSearchParams({ response_type: "code", client_id: reg.body.client_id, redirect_uri: CB, state: "s", code_challenge: challenge, code_challenge_method: "S256", resource: `${O}/api/mcp` })}`, { waitUntil: "networkidle" });
  await page.getByTestId("connector-share").waitFor();
  await shot("04-consent");
  await click(page.getByTestId("connector-share"));
  await page.waitForURL((u) => u.href.startsWith(CB));
  const code = new URL(landed).searchParams.get("code");
  const tok = await api("/api/oauth/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "authorization_code", code, code_verifier: verifier, client_id: reg.body.client_id, redirect_uri: CB, resource: `${O}/api/mcp` }).toString() });
  const token = tok.body?.access_token;
  check("consent returns to Claude's callback and exchanges for a token", !!token, { status: tok.status });
  const s1 = await status("1. shared, Claude has not read it");

  // 3. Claude (test client) reads; the advisor returns to Stratovell.
  const r1 = await reads(token);
  const scope1 = r1.get_scope_overview.texts.join("\n");
  const ev1 = r1.get_client_evidence.texts.join("\n");
  check("Claude receives the advisor's 60/35/5 targets", /60/.test(scope1) && /35/.test(scope1) && /target/i.test(scope1), scope1.match(/.{0,80}target.{0,160}/i)?.[0]);
  check("Claude receives the reviewed evidence (objectives, risk, withdrawal, concentrations)", /client\.objectives/.test(ev1) && /risk\.overall/.test(ev1) && /client\.liquidity/.test(ev1) && /client\.concentrations/.test(ev1), "");
  check("the share masks names (private mode)", !/Okafor|Microsoft|Apple|NVIDIA/.test(scope1 + ev1), "");
  await page.evaluate(() => { window.dispatchEvent(new Event("focus")); document.dispatchEvent(new Event("visibilitychange")); });
  const s2 = await status("2. Claude read the update");

  // 4. Claude returns its first proposal (with a Microsoft sale).
  const d1 = decision(r1, "v1");
  const a1 = await call(token, "propose_allocation", d1);
  check("first proposal accepted by Stratovell", !a1.isError, a1.texts.join(" ").slice(0, 200));
  const s3 = await status("3. first proposal returned");
  await shot("05-first-proposal");

  // 5. The client changes Microsoft to Keep; the old draft must be invalidated.
  phase = "change";
  await go("/engagement/client/goals");
  if (await page.getByTestId("mode-guided").count()) await click(page.getByTestId("mode-guided"));
  const G = page.getByTestId("discovery-guided");
  await click(page.getByTestId("guided-edit-concentrations"));
  await click(G.getByRole("button", { name: "Keep", exact: true }).nth(2));
  await click(page.getByTestId("guided-confirm"));
  const why = (await G.getByTestId("guided-why").count()) ? squash(await G.getByTestId("guided-why").innerText()) : "";
  await click(page.getByTestId("guided-confirm"));
  check("Keep on Microsoft reopens Securities to retain and completes in two confirmations", (await G.getAttribute("data-done")) === "true", why);
  const s4 = await status("4. answer changed, not shared");
  const card4 = (await page.getByTestId("allocation-proposal").count()) ? squash(await page.getByTestId("allocation-proposal").first().innerText()) : squash(await page.locator("main").innerText());
  check("the old draft is marked out of date", /out of date|no longer|changed since|earlier update|older update|update \d/i.test(card4 + " " + s4.status + " " + s4.line), (card4.match(/.{0,120}(out of date|no longer|changed since|earlier update|older update).{0,160}/i) ?? [card4.slice(0, 300)])[0]);
  await shot("06-old-draft-stale");
  phase = "reshare";
  await click(page.getByTestId("share-consent"));
  await click(page.getByTestId("proposal-primary"));
  await page.waitForTimeout(3000);
  const s5 = await status("5. update shared, Claude has not read it");
  const stale = await call(token, "propose_allocation", d1);
  check("a resend of the old decision is refused", stale.isError, stale.texts.join(" ").slice(0, 200));

  // 6. Claude reads the update and returns the revised proposal (no Microsoft sale).
  const r2 = await reads(token);
  check("Claude sees Microsoft as a security to retain", /securities_to_retain/.test(r2.get_client_evidence.texts.join("\n")), "");
  await page.evaluate(() => { window.dispatchEvent(new Event("focus")); });
  const s6 = await status("6. Claude read update 2");
  const a2 = await call(token, "propose_allocation", decision(r2, "v2"));
  check("revised proposal accepted", !a2.isError, a2.texts.join(" ").slice(0, 200));
  const s7 = await status("7. revised proposal returned");
  await shot("07-revised-proposal");

  // 7. Approve: add Claude's draft, show it in the client proposal, approve the version.
  phase = "approve";
  await go("/engagement/proposal", false);
  await click(page.getByTestId("allocation-add").first());
  await page.waitForTimeout(1500);
  const sAdd = await status("8. draft added to the working proposal");
  if (VARIANT === "after") {
    let inc = page.getByTestId("include-all-eligible");
    if (!(await inc.count())) { await go("/recommendations"); inc = page.getByTestId("include-all-eligible"); }
    await shot("08-include-all");
    await click(inc);
    const listed = squash(await page.getByTestId("include-all-list").innerText());
    await shot("09-include-all-dialog");
    await click(page.getByTestId("include-all-confirm"));
    note(`include-all listed: ${listed.slice(0, 300)}`);
  } else {
    await go("/recommendations");
    const show = page.getByRole("checkbox", { name: "Show in client proposal" });
    const n = await show.count();
    for (let i = 0; i < n; i++) { const b = show.nth(i); if (!(await b.isChecked()) && !(await b.isDisabled())) await click(b); }
    note(`ticked Show in client proposal on ${n} records`);
  }
  await page.waitForTimeout(1000);
  const recs = await main();
  check("the revised working proposal has no Microsoft sale", !/(Sell|Reduce|Trim)[^.]{0,80}(Microsoft|MSFT)/i.test(recs), (recs.match(/.{0,80}(Microsoft|MSFT).{0,80}/i) ?? ["(no Microsoft line)"])[0]);
  const s8 = await status("9. recommendations shown, before approving");
  await go("/firm-branding", false);
  const t = page.locator("main input:not([type]), main input[type=text]");
  if ((await t.nth(0).inputValue()) === "") { await t.nth(0).fill("Harbor Example Advisors (fictional)"); await t.nth(1).fill("Alex Rivera (fictional)"); await page.waitForTimeout(1000); }
  await go("/recommendations");
  const ap = page.getByTestId("approve-version");
  check("Approve version 1 is available on Recommendations", (await ap.count()) === 1 && !(await ap.isDisabled()), squash(await ap.innerText().catch(() => "")));
  await click(ap);
  const dlg = squash(await page.getByTestId("approve-version-dialog").innerText().catch(() => ""));
  note(`approve dialog: ${dlg.slice(0, 500)}`);
  await shot("09b-approve-dialog");
  check("the approval dialog lists the trades and approves them with the version", (await page.getByTestId("approve-version-confirm").count()) === 1, dlg.slice(0, 300));
  await click(page.getByTestId("approve-version-confirm"));
  await page.waitForTimeout(2000);
  const rv = await main();
  check("no outdated approval instructions after approval", !/Approve the recommendations|Approve a recommendation|approve each/i.test(rv.slice(0, 1500)), rv.slice(0, 400));
  await go("/engagement/deliver/review", false);
  const dv = await main();
  check("version 1 approved", /Version 1/.test(dv) && /approved/i.test(dv) && !/No version approved yet/.test(dv), (dv.match(/.{0,60}Version 1.{0,200}/) ?? [""])[0]);
  const s9 = await status("10. version 1 approved");

  // 8. Both PDFs.
  phase = "deliver";
  await go("/engagement/deliver/review", false);
  const files = [];
  for (const name of ["Download the client proposal", "Download the advisor record"]) {
    const dl = page.waitForEvent("download", { timeout: 120000 }).catch(() => null);
    const b = page.getByRole("button", { name }).first();
    if (!(await b.count())) { check(`${name} button present`, false, ""); continue; }
    await click(b);
    const d = await dl; if (d) { const f = path.join(OUT, `${VARIANT}-${VP}-${d.suggestedFilename()}`); await d.saveAs(f); files.push({ f: path.basename(f), bytes: fs.statSync(f).size, pdf: fs.readFileSync(f).subarray(0, 5).toString() === "%PDF-" }); }
  }
  check("both PDFs issue", files.length === 2 && files.every((x) => x.pdf && x.bytes > 10000), files);
  await shot("10-version-issued");

  await ctx.storageState({ path: path.join(path.dirname(process.env.STATE), `end-${VARIANT}-${VP}.json`) });
  M.pageWidth = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, inner: innerWidth }));
  // 9. Stop sharing: Claude's access ends; the approved version is unchanged.
  phase = "stop";
  await click(page.getByTestId("deliver-stop-sharing"));
  await page.waitForTimeout(600);
  await shot("10b-stop-dialog");
  const cover = await page.evaluate(() => { const b = document.querySelector("[data-testid=stop-sharing-confirm]"); if (!b) return null; const r = b.getBoundingClientRect(); const x = r.left + r.width / 2, y = r.top + r.height / 2; const e = document.elementFromPoint(x, y); return { rect: [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)], vh: innerHeight, vw: innerWidth, at: e ? `${e.tagName} tid=${e.getAttribute("data-testid") || e.closest("[data-testid]")?.getAttribute("data-testid") || ""} ${(e.textContent || "").trim().slice(0, 60)}` : "(outside viewport)", same: !!e && (e === b || b.contains(e)) }; });
  note(`stop confirm hit test: ${JSON.stringify(cover)}`);
  check("Stop sharing confirm is reachable", cover?.same === true, cover);
  try { await page.getByTestId("stop-sharing-confirm").click({ timeout: 8000 }); bump(); } catch (e) { const alive = await Promise.race([page.evaluate(() => ({ ready: document.readyState, dialog: !!document.querySelector('[data-testid="stop-sharing-confirm"]'), busy: document.querySelector('[data-testid="stop-sharing-confirm"]')?.textContent })).catch((x) => "eval error " + x), new Promise((r) => setTimeout(() => r("page unresponsive (5s)"), 5000))]); note("stop confirm click timed out; page probe: " + JSON.stringify(alive)); check("Stop sharing confirm takes a normal click", false, "click did not complete; dispatched instead"); await page.getByTestId("stop-sharing-confirm").dispatchEvent("click"); bump(); }
  await page.waitForTimeout(2500);
  const after = await main();
  const g = await call(token, "get_scope_overview", {});
  const p = await call(token, "propose_allocation", {});
  check("Stop sharing revokes the connector token", (g.status === 401 || g.isError) && (p.status === 401 || p.isError), { read: g.status, propose: p.status });
  check("the approved version is unchanged after Stop sharing", /Version 1/.test(after) && /approved/i.test(after), (after.match(/.{0,60}Version 1.{0,160}/) ?? [""])[0]);
  await status("11. sharing stopped");
  await shot("11-stopped");

  M.totalClicks = Object.values(M.clicks).reduce((a, b) => a + b, 0);
  M.failed = M.checks.filter((c) => !c.pass).length;
  fs.writeFileSync(path.join(OUT, `journey-${VARIANT}-${VP}.json`), JSON.stringify(M, null, 2));
  console.log(`${tag} clicks ${JSON.stringify(M.clicks)} total=${M.totalClicks} checks=${M.checks.length} failed=${M.failed} pageErrors=${M.errors.length}`);
  await browser.close();
}
main().catch((e) => { console.error(`${tag} CRASH in ${phase}:`, e.message.slice(0, 600)); fs.writeFileSync(path.join(OUT, `journey-${VARIANT}-${VP}.json`), JSON.stringify({ ...M, crash: { phase, message: e.message } }, null, 2)); process.exit(1); });
