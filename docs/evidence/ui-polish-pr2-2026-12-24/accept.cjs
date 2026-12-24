// PR 2 acceptance (FINAL_UI_UX_POLISH_PLAN.md 8a, 8l, 8m) on the built app, fictional Okafor household only, in a
// fresh browser on an isolated *.localhost origin with its own PGlite database. The scripted connector client
// (mcp.cjs, run by this cloud session at each gate) stands in for Claude: no model calls.
//   DEVICE=desktop|mobile node accept.cjs
const { chromium, devices } = require("playwright");
const crypto = require("node:crypto"), fs = require("node:fs"), path = require("node:path");

const DEVICE = process.env.DEVICE ?? "desktop";
const O = process.env.ORIGIN ?? "http://pr2.localhost:3991";
const CB = "https://claude.ai/api/mcp/auth_callback";
const DIR = __dirname, OUT = path.join(DIR, "out"), CL = path.join(DIR, "claude"), SECRET = path.join(DIR, "secret");
const R = { device: DEVICE, origin: O, checks: [], errors: [], notes: [], clicks: {}, audit: [] };
const sq = (t) => String(t ?? "").replace(/\s+/g, " ").trim();
const save = () => fs.writeFileSync(path.join(OUT, `result-${DEVICE}.json`), JSON.stringify(R, null, 1));
const check = (id, pass, detail) => { R.checks.push({ id, pass: !!pass, detail }); console.log(`${pass ? "PASS" : "FAIL"} [${DEVICE}] ${id} ${JSON.stringify(detail ?? "").slice(0, 300)}`); save(); };
const note = (t) => { R.notes.push(t); console.log(t); save(); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function gate(name, info) {
  const f = path.join(CL, `go-${name}`);
  fs.writeFileSync(path.join(CL, `waiting-${name}.json`), JSON.stringify(info ?? {}, null, 1));
  console.log(`GATE ${name}: waiting`);
  while (!fs.existsSync(f)) await sleep(1000);
  console.log(`GATE ${name}: released`);
}

(async () => {
  for (const d of [OUT, CL]) fs.mkdirSync(d, { recursive: true });
  const browser = await chromium.launch();
  const opts = DEVICE === "mobile" ? { ...devices["iPhone 13"] } : { viewport: { width: 1360, height: 900 }, deviceScaleFactor: 2 };
  const ctx = await browser.newContext({ ...opts, acceptDownloads: true });
  let landed = null;
  await ctx.route("https://claude.ai/**", (r) => { landed = r.request().url(); return r.fulfill({ status: 200, contentType: "text/html", body: "<p>Claude's callback (intercepted)</p>" }); });
  const page = await ctx.newPage();
  page.setDefaultTimeout(30_000);
  page.on("dialog", (d) => d.accept());
  page.on("pageerror", (e) => R.errors.push(String(e.message).slice(0, 300)));
  const shot = (name) => page.screenshot({ path: path.join(OUT, `${DEVICE}-${name}.png`) });
  const go = async (p) => { await page.goto(O + p); await page.waitForLoadState("networkidle").catch(() => {}); await sleep(1000); };
  const ws = () => page.evaluate(() => {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i); let v; try { v = JSON.parse(localStorage.getItem(k)); } catch { continue; }
      const s = v?.state ?? v;
      if (s && Array.isArray(s.snapshots) && Array.isArray(s.recommendations)) return { key: k, state: s };
    }
    return null;
  });
  const nextLabel = async () => sq(await page.getByTestId("next-label").first().innerText().catch(() => ""));
  const fits = async () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
  const recheck = async () => { await page.evaluate(() => { dispatchEvent(new Event("focus")); document.dispatchEvent(new Event("visibilitychange")); }); await sleep(3000); };
  const pill = async () => sq(await page.getByTestId("readiness-pill").first().innerText().catch(() => ""));
  // Header: the primary-styled controls and every control label (including the More actions list once open).
  const header = () => page.getByTestId("rec-header-actions");
  const primaries = async () => header().locator("button, a").evaluateAll((els) => els.filter((e) => e.offsetParent !== null && /(^|\s)bg-navy-700(\s|$)/.test(e.className)).map((e) => e.getAttribute("data-testid") ?? e.textContent.trim()));
  const labels = async () => header().locator("button, a").evaluateAll((els) => els.filter((e) => e.offsetParent !== null).map((e) => e.textContent.replace(/\s+/g, " ").trim()));

  // 8m: every readiness row on Approve & present has one button named for what it does; follow each to its target.
  async function auditReadiness(stage) {
    await go("/engagement/deliver/review");
    const rows = await page.locator("[data-testid=readiness-go]").evaluateAll((els) => els.map((a) => ({
      button: a.textContent.replace(/\s+/g, " ").trim(),
      href: a.getAttribute("href"),
      codes: [...a.closest("li").querySelectorAll("[data-code]")].map((e) => e.getAttribute("data-code")),
      steps: [...a.closest("li").querySelectorAll("summary span")].map((e) => e.textContent.trim()),
    })));
    check(`${stage}: no readiness button says only "Fix"`, rows.every((r) => r.button !== "Fix" && r.button !== "Open"), rows.map((r) => r.button));
    const keys = rows.map((r) => `${r.button}|${r.href}`);
    check(`${stage}: no two readiness rows perform the same action`, new Set(keys).size === keys.length, keys);
    for (const r of rows) {
      const u = new URL(r.href, O);
      await page.goto(u.href); await page.waitForLoadState("networkidle").catch(() => {}); await sleep(1500);
      const here = new URL(page.url());
      const pathOk = here.pathname === u.pathname;
      const hash = u.hash.slice(1);
      const anchorOk = !hash || (await page.locator(`[id="${hash}"]`).count()) > 0;
      // ?next=1 opens the Start-a-new-proposal confirmation, or the step is already done (nothing left to set aside).
      const nextOk = u.searchParams.get("next") !== "1" || (await page.locator("[data-testid=approve-version-dialog]").count()) > 0 || (await page.getByTestId("new-proposal-started").count()) > 0;
      R.audit.push({ stage, ...r, landed: here.pathname + here.search + here.hash, pathOk, anchorOk, nextOk });
      check(`${stage}: "${r.button}" (${r.codes.join(", ")}) opens ${r.href}`, pathOk && anchorOk && nextOk, { landed: here.pathname + here.hash, anchorOk, nextOk });
      if (u.searchParams.get("next") === "1" && (await page.locator("[data-testid=approve-version-dialog]").count())) await page.keyboard.press("Escape");
    }
    return rows;
  }

  try {
    // 1. Restore the fictional backup: version 1 approved, its recommendations still in the working proposal.
    await go("/settings");
    await page.locator("[data-testid=backup-file]").setInputFiles(path.join(DIR, "okafor-repeat.json"));
    await page.locator("[data-testid=backup-preview]").waitFor();
    const other = page.locator("[data-testid=backup-other-client] input[type=checkbox]");
    if (await other.count()) await other.check();
    const firm = page.locator("[data-testid=backup-replace-firm]");
    if (await firm.count()) await firm.check();
    await page.locator("[data-testid=backup-replace]").click();
    await page.locator("[data-testid=backup-message]").waitFor();
    check("fictional Okafor backup restored", /restor/i.test(await page.locator("[data-testid=backup-message]").innerText()));
    let w = await ws();
    const v1Ids = w.state.snapshots[0].inputs.recommendations.map((r) => r.id);

    // 2. Before the next proposal: Start a new proposal is the one primary header action (8a).
    await go("/engagement/proposal?step=review");
    await header().waitFor();
    const p0 = await primaries();
    check("8a: while an earlier version's recommendations are in the proposal, Start a new proposal is the one primary action", p0.length === 1 && p0[0] === "start-new-proposal-open", p0);
    if (DEVICE === "mobile") check("review header fits the phone width", await fits());
    await header().scrollIntoViewIfNeeded();
    await shot("1-header-start-new");

    // 3. Issue version 1, then Prepare the next proposal from Deliver (PR 1's flow).
    await go("/engagement/deliver/review");
    const dlp = page.waitForEvent("download", { timeout: 120000 }).catch(() => null);
    await page.getByTestId("client-proposal-1").click();
    const d1 = await dlp;
    check("version 1 client proposal issues", !!d1);
    await sleep(1500);
    w = await ws();
    const v1Issued = JSON.stringify(w.state.snapshots[0]);
    await go("/engagement/deliver/review");
    await page.getByTestId("prepare-next-proposal").click();
    await page.locator("[data-testid=approve-version-dialog]").waitFor();
    await page.locator("[data-testid=start-new-proposal-confirm]").click();
    await page.locator("[data-testid=new-proposal-started]").waitFor();

    // 4. 8m: with nothing in the working proposal, readiness says what to do in its own words, and its button goes there.
    await go("/engagement/deliver/review");
    const list0 = sq(await page.locator("main").innerText());
    check("8m: after Prepare the next proposal, readiness reads Prepare the recommendations with Claude, or write your own", list0.includes("Prepare the recommendations with Claude, or write your own") && !/Approve a recommendation and include it/.test(list0), (list0.match(/.{0,60}Prepare the recommendations.{0,60}/) ?? [""])[0]);
    await page.locator("[data-testid=readiness-go]").first().scrollIntoViewIfNeeded().catch(() => {});
    await shot("2-readiness-empty-proposal");
    const a0 = await auditReadiness("empty proposal");
    check("8m: its button reads Prepare the proposal", a0.some((r) => r.codes.includes("approved_recs") && r.button === "Prepare the proposal"), a0.map((r) => r.button));

    // 5. 8a: the header has one primary action and More actions holds the rest; no two controls do the same thing.
    await go("/engagement/proposal?step=review");
    await header().waitFor();
    const p1 = await primaries();
    check("8a: Approve version 2 is the one primary header action", p1.length === 1 && p1[0] === "approve-version", p1);
    const closed = await labels();
    check("8a: Keep current holdings and New recommendation are not header buttons", !closed.some((l) => /Keep current holdings|New recommendation/.test(l)), closed);
    const more = page.getByTestId("more-actions");
    await more.click();
    await sleep(300);
    check("8a: More actions opens (aria-expanded)", (await more.getAttribute("aria-expanded")) === "true");
    const menu = sq(await page.getByTestId("more-actions-list").innerText());
    check("8a: More actions lists Keep current holdings and New recommendation", /Keep current holdings/.test(menu) && /New recommendation/.test(menu), menu);
    const mb = await page.getByTestId("more-actions-list").boundingBox(), hb = await header().boundingBox();
    const vw = await page.evaluate(() => window.innerWidth);
    check("8a: the More actions menu opens within the content column and the window", !!mb && !!hb && mb.x >= hb.x - 1 && mb.x + mb.width <= vw + 1, { menu: mb, header: hb, vw });
    const open = await labels();
    check("8a: no two header controls have the same label", new Set(open).size === open.length, open);
    if (DEVICE === "mobile") check("open More actions fits the phone width", await fits());
    await shot("3-more-actions");
    await page.keyboard.press("Escape");
    await sleep(300);
    check("8a: Escape closes More actions", (await more.getAttribute("aria-expanded")) === "false");

    // 6. Share with the scripted connector.
    await go("/firm-branding");
    await go("/engagement/proposal");
    const reg = await page.evaluate(async ([cb]) => (await fetch("/api/oauth/register", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ client_name: "Scripted MCP test client (stands in for Claude; PR 2 acceptance)", redirect_uris: [cb] }) })).json(), [CB]);
    const verifier = crypto.randomBytes(32).toString("base64url"); const challenge = crypto.createHash("sha256").update(verifier).digest("base64url");
    await page.goto(`${O}/oauth/authorize?${new URLSearchParams({ response_type: "code", client_id: reg.client_id, redirect_uri: CB, state: crypto.randomBytes(8).toString("hex"), code_challenge: challenge, code_challenge_method: "S256", resource: `${O}/api/mcp` })}`);
    await page.getByTestId("connector-share").waitFor();
    await page.getByTestId("connector-share").click();
    await page.waitForURL((u) => u.href.startsWith(CB));
    const code = new URL(landed).searchParams.get("code");
    await page.goto(O + "/engagement/proposal");
    const tok = await page.evaluate(async (f) => (await fetch("/api/oauth/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(f).toString() })).json(), { grant_type: "authorization_code", code, code_verifier: verifier, client_id: reg.client_id, redirect_uri: CB, resource: `${O}/api/mcp` });
    check("consent exchanged for a connector token", !!tok.access_token);
    fs.writeFileSync(path.join(SECRET, "token"), tok.access_token ?? "", { mode: 0o600 });

    // 7. Claude's draft comes back. Clicks from "draft returned" to "version approved": Add, Approve version 2, Approve.
    await gate("c1", { step: "read the share and return the new proposal" });
    await go("/engagement/proposal");
    await recheck();
    await page.getByTestId("allocation-proposal").first().waitFor();
    let clicks = 0;
    await page.getByTestId("allocation-add").first().click(); clicks++; await sleep(1500);
    await recheck();
    await page.getByTestId("approve-version").first().click(); clicks++; await sleep(1200);
    const dlg = page.getByTestId("approve-version-dialog");
    await dlg.waitFor();
    // 8l: the dialog's figures are the preview's figures.
    const figs = await page.getByTestId("version-figures-row").evaluateAll((rows) => rows.map((r) => [...r.children].map((c) => c.textContent.replace(/\s+/g, " ").trim())));
    const box = page.getByTestId("approve-version-include");
    const ticked = (await box.count()) ? await box.locator("input[type=checkbox]").isChecked() : null;
    const dtext = sq(await dlg.innerText());
    if (DEVICE === "mobile") check("approval dialog fits the phone width", await fits());
    await page.getByTestId("version-figures").scrollIntoViewIfNeeded().catch(() => {});
    await shot("4-approve-dialog");
    await page.keyboard.press("Escape"); await sleep(500);
    await go("/engagement/proposal?step=review");
    const panel = await page.getByTestId("kom-move-row").evaluateAll((rows) => rows.map((r) => [...r.children].map((c) => c.textContent.replace(/\s+/g, " ").trim())));
    note(`dialog rows ${JSON.stringify(figs)}; preview rows ${JSON.stringify(panel)}`);
    check("8l: the dialog's after-approval rows equal the Keep or move preview's Move rows", figs.length > 0 && JSON.stringify(figs) === JSON.stringify(panel), { figs, panel });
    check("8l: Okafor version 2 holds 60.0 / 35.0 / 5.0", ["60.0", "35.0", "5.0"].every((p) => figs.some((r) => r[1]?.startsWith(p))), figs.map((r) => r[1]));
    note(`dialog text: ${dtext.slice(0, 600)}`);
    check("8l: the dialog shows the trade count", /After approval: \d+ trades?\./.test(dtext) && !/as the Keep or move preview shows/.test(dtext), (dtext.match(/After approval:[^.]*\./) ?? [""])[0]);
    check("include step: Also show these N explanations is offered and ticked (approval would otherwise be refused)", ticked === true && /Also show these \d+ explanations in the client proposal/.test(dtext), { ticked });
    // Count as the advisor would do it: reopen and approve (the inspection above is not part of the path).
    await page.getByTestId("approve-version").first().click(); await sleep(1000);
    await page.getByTestId("approve-version-confirm").click(); clicks++; await sleep(2500);
    R.clicks.draftReturnedToApproved = clicks;
    R.clicks.baselineAt9b648f1 = { pr1Journey: 5, withRefusalInclude: 4, note: "PR 1's accept.cjs: Add, Include all eligible, Include, Approve version 2, Approve. The shortest path on 9b648f1 opens the dialog, is refused, uses its Include all eligible, then Approve: 4." };
    check("plan: draft returned → version approved in 3 clicks or fewer (was 5)", clicks <= 3, clicks);
    w = await ws();
    const v2 = w.state.snapshots.find((s) => s.version === 2);
    check("version 2 approved with only the new recommendations, each shown in the client proposal; version 1 unchanged", !!v2 && v2.inputs.recommendations.every((r) => !v1Ids.includes(r.id)) && v2.inputs.recommendations.every((r) => r.includeInPdf !== false) && JSON.stringify(w.state.snapshots.find((s) => s.version === 1)) === v1Issued, { v2: v2?.inputs.recommendations.length });
    const cards = () => page.locator("#review [id^=rec-]").evaluateAll((els) => els.filter((e) => !e.closest("[data-testid=version-history]") && /^rec-[A-Za-z0-9_-]+$/.test(e.id)).map((e) => e.id.slice(4)));
    // Codex review of a719e27 (P2): rejecting a recommendation frozen in version 2 keeps its card, Reopen and Add a reason.
    w = await ws();
    const v2ids = new Set((w.state.snapshots.find((x) => x.version === 2)?.inputs.recommendations ?? []).map((r) => r.id));
    await go("/engagement/proposal?step=review");
    const now2 = await cards();
    const vTarget = now2.find((id) => v2ids.has(id) && w.state.recommendations.find((r) => r.id === id)?.approvedByAdvisor);
    const vAt = (w.state.workingDraft?.memberIds ?? []).indexOf(vTarget);
    note(`version 2 member to reject: ${vTarget} at ${vAt}`);
    await page.locator(`[id="rec-${vTarget}"]`).getByTestId("rec-reject").click(); await sleep(1200);
    const vCard = page.locator(`[id="rec-${vTarget}"]`);
    const inHistory = await page.locator(`[data-testid=version-history] [id="rec-${vTarget}"]`).count();
    check("a version 2 recommendation rejected on its card stays a card, not history", !!vTarget && (await cards()).includes(vTarget) && inHistory === 0, { inHistory });
    check("its card offers Reopen and Add a reason", (await vCard.getByTestId("rec-reopen").count()) === 1 && (await vCard.getByTestId("rec-reject-reason").count()) === 1);
    await vCard.scrollIntoViewIfNeeded(); await shot("9-rejected-version-member");
    await vCard.getByTestId("rec-reopen").click(); await sleep(1200);
    w = await ws();
    check("Reopen returns it to its place in the working proposal", (w.state.workingDraft?.memberIds ?? []).indexOf(vTarget) === vAt, { at: (w.state.workingDraft?.memberIds ?? []).indexOf(vTarget), vAt });
    // Rejecting removed its approval, so it is a draft again: the advisor approves it on its card, as before.
    check("after Reopen it waits for approval again (next step names it)", w.state.recommendations.find((r) => r.id === vTarget)?.approvedByAdvisor !== true);
    await page.locator(`[id="rec-${vTarget}"]`).getByTestId("rec-approve").locator("input").check(); await sleep(1200);
    w = await ws();
    check("approving it again on its card restores the version 2 working proposal", w.state.recommendations.find((r) => r.id === vTarget)?.approvedByAdvisor === true);
    await go("/engagement/deliver/review");
    await shot("5-version-2-approved");

    // 8. O1: a change Claude hasn't seen after approval: the pill agrees with the next step.
    await go("/engagement/proposal");
    await page.getByTestId("prepare-edit-targets").click(); await sleep(1000);
    await page.getByLabel("Target weight for Fixed Income, percent").fill("34");
    await page.getByLabel("Target weight for Cash & Equivalents, percent").fill("6");
    await page.getByLabel("Target weight for Cash & Equivalents, percent").blur();
    await sleep(1000);
    await go("/engagement/proposal");
    await recheck();
    check("O1: next step reads Share the update with Claude, then approve version 3", (await nextLabel()) === "Share the update with Claude, then approve version 3", await nextLabel());
    check("O1: the header pill reads Update to share with Claude", (await pill()) === "Update to share with Claude", await pill());
    await shot("6-o1-pill");
    await auditReadiness("O1");
    await go("/engagement/proposal");
    await page.getByTestId("next-go").click(); await sleep(800);
    const sc = page.getByTestId("share-control");
    if (await sc.getByTestId("share-consent").count()) await sc.getByTestId("share-consent").check();
    await sc.getByTestId("proposal-primary").click(); await sleep(4000);
    await recheck();
    check("after sharing: next step reads Approve version 3", (await nextLabel()) === "Approve version 3", await nextLabel());

    // 9. Claude's revised draft: Reject and Reopen on the card.
    await gate("c2", { step: "read the new revision and return a revised proposal" });
    await go("/engagement/proposal");
    await recheck();
    await page.getByTestId("allocation-add").first().click(); await sleep(1500);
    await go("/engagement/proposal?step=review");
    const before = await cards();
    w = await ws();
    const members0 = w.state.workingDraft?.memberIds ?? [];
    const target = before[1] ?? before[0];
    const at0 = members0.indexOf(target);
    note(`cards ${before.length}; rejecting ${target} at working-proposal index ${at0}`);
    const card = page.locator(`[id="rec-${target}"]`);
    await card.getByTestId("rec-reject").click(); await sleep(1200);
    R.clicks.reject = 1;
    w = await ws();
    check("one click rejects the recommendation (stored as excluded)", w.state.recommendations.find((r) => r.id === target)?.status === "excluded", w.state.recommendations.find((r) => r.id === target)?.status);
    check("the rejected card stays where it was, with Reopen and Add a reason", JSON.stringify(await cards()) === JSON.stringify(before) && (await card.getByTestId("rec-reopen").count()) === 1 && (await card.getByTestId("rec-reject-reason").count()) === 1, await cards());
    await card.scrollIntoViewIfNeeded();
    await shot("7-rejected-card");
    await card.getByTestId("rec-reopen").click(); await sleep(1200);
    w = await ws();
    const back = w.state.recommendations.find((r) => r.id === target)?.status;
    check("Reopen returns it to its old position in the working proposal", back !== "excluded" && (w.state.workingDraft?.memberIds ?? []).indexOf(target) === at0, { status: back, at: (w.state.workingDraft?.memberIds ?? []).indexOf(target), at0 });
    check("after Reopen the card list is unchanged", JSON.stringify(await cards()) === JSON.stringify(before));
    await card.scrollIntoViewIfNeeded();
    await shot("8-reopened-card");
    if (DEVICE === "mobile") check("cards fit the phone width", await fits());
    await auditReadiness("revised draft");


    w = await ws();
    check("version 1 snapshot unchanged at the end", JSON.stringify(w.state.snapshots.find((s) => s.version === 1)) === v1Issued);
  } catch (e) {
    if (e !== "done") { console.error("CRASH", String(e.message ?? e).slice(0, 800)); R.crash = String(e.message ?? e); await shot("crash").catch(() => {}); }
  }
  check("no page errors", R.errors.length === 0, R.errors);
  R.failed = R.checks.filter((c) => !c.pass).length; save();
  console.log(`DONE checks=${R.checks.length} failed=${R.failed}`);
  await browser.close();
})();
