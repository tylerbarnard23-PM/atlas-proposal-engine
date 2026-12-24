// PR 1 acceptance (FINAL_UI_UX_POLISH_PLAN.md 8j, 8k, 8b, O1) on the built app, fictional Okafor household only,
// in a fresh browser on an isolated *.localhost origin with its own PGlite database. The scripted connector client
// (mcp.cjs, run by this cloud session at each gate) stands in for Claude: no model calls.
//   DEVICE=desktop|mobile node accept.cjs
const { chromium, devices } = require("playwright");
const crypto = require("node:crypto"), fs = require("node:fs"), path = require("node:path");

const DEVICE = process.env.DEVICE ?? "desktop";
const O = process.env.ORIGIN ?? "http://pr1.localhost:3990";
const CB = "https://claude.ai/api/mcp/auth_callback";
const DIR = __dirname, OUT = path.join(DIR, "out"), CL = path.join(DIR, "claude"), SECRET = path.join(DIR, "secret");
const V1_TITLES = ["Reduce Vanguard Total Stock Market ETF by USD 567,625", "Reduce Vanguard Total Intl Stock ETF by USD 41,250", "Increase iShares Core U.S. Aggregate Bond ETF by USD 608,875"];
const R = { device: DEVICE, origin: O, checks: [], errors: [], notes: [], clicks: {} };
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
const json = async (r) => { const t = await r.text(); try { return JSON.parse(t); } catch { return { raw: t.slice(0, 200) }; } };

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
  const works = async () => page.locator("[data-testid=claude-work]").evaluateAll((els) => els.map((e) => e.getAttribute("data-work")));
  // Where each label sits: the share status, the draft card's block, or Recommendations.
  const where = async () => page.locator("[data-testid=claude-work]").evaluateAll((els) => els.map((e) => `${e.getAttribute("data-work")}@${e.closest("[data-testid=share-control]") ? "share-status" : e.closest("#review") ? "recommendations" : e.parentElement?.querySelector("[data-testid=allocation-review]") ? "draft-card" : "other"}`));
  const fits = async () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
  const recheck = async () => { await page.evaluate(() => { dispatchEvent(new Event("focus")); document.dispatchEvent(new Event("visibilitychange")); }); await sleep(3000); };

  try {
    // 1. Restore the fictional backup: version 1 approved and issued, its recommendations still in the working proposal.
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
    const v1Before = JSON.stringify(w.state.snapshots[0]);
    const v1Ids = w.state.snapshots[0].inputs.recommendations.map((r) => r.id);
    note(`version 1: ${v1Ids.length} recommendations, fingerprint ${w.state.snapshots[0].fingerprint}`);

    // 2. Deliver before issue: the download is the primary step, as before.
    await go("/engagement/deliver/review");
    check("before issue: next step is Download the client proposal for version 1", (await nextLabel()) === "Download the client proposal for version 1", await nextLabel());
    check("before issue: no Prepare the next proposal yet", (await page.getByTestId("prepare-next-proposal").count()) === 0);
    const dlp = page.waitForEvent("download", { timeout: 120000 }).catch(() => null);
    await page.getByTestId("client-proposal-1").click();
    const d1 = await dlp;
    const f1 = d1 ? path.join(OUT, `${DEVICE}-${d1.suggestedFilename()}`) : null;
    if (d1) await d1.saveAs(f1);
    const b1 = f1 ? fs.readFileSync(f1) : Buffer.alloc(0);
    check("version 1 client proposal issues (PDF)", b1.subarray(0, 5).toString() === "%PDF-" && b1.length > 10000, { bytes: b1.length });
    await sleep(1500);
    w = await ws();
    const v1Issued = JSON.stringify(w.state.snapshots[0]);

    // 3. Deliver after issue: Prepare the next proposal is the primary step; download is secondary; version 1 stays issued.
    await go("/engagement/deliver/review");
    const prep = page.getByTestId("prepare-next-proposal");
    check("Deliver: Prepare the next proposal is shown on the issued latest version", await prep.isVisible());
    const dlClass = (await page.getByTestId("client-proposal-1").getAttribute("class")) ?? "";
    check("Deliver: Download the client proposal is no longer the primary (green) action", !dlClass.includes("bg-positive-600"), dlClass.slice(0, 120));
    check("Deliver: Present version 1 stays available", await page.getByTestId("present-1").isVisible());
    check("next step bar: Prepare the next proposal", (await nextLabel()) === "Prepare the next proposal", await nextLabel());
    if (DEVICE === "mobile") check("Deliver fits the phone width", await fits());
    await prep.scrollIntoViewIfNeeded();
    await shot("2-deliver");

    // Client home: the row's next step is the next proposal.
    await go("/clients");
    const home = sq(await page.locator("main").innerText());
    check("client home: next step reads Prepare the next proposal", /Prepare the next proposal/.test(home), (home.match(/.{0,80}Prepare the next proposal.{0,40}/) ?? [home.slice(0, 200)])[0]);
    await shot("1-client-home");
    await go("/engagement/deliver/review");

    // 4. One click opens the confirmation; the flag leaves the address; confirming is the second click.
    await page.getByTestId("prepare-next-proposal").click();
    R.clicks.deliverToConfirmation = 1;
    const dlg = page.locator("[data-testid=approve-version-dialog]");
    await dlg.waitFor();
    const dtext = sq(await dlg.innerText());
    check("one click from Deliver opens Prepare the next proposal?", /Prepare the next proposal\?/.test(dtext) && /version 1/.test(dtext) && /stay exactly as approved/.test(dtext), dtext.slice(0, 260));
    await sleep(500);
    check("the address no longer carries next=1", !page.url().includes("next=1"), page.url());
    await shot("3-confirm");
    await page.locator("[data-testid=start-new-proposal-confirm]").click();
    R.clicks.deliverToStarted = 2;
    const notice = page.locator("[data-testid=new-proposal-started]");
    await notice.waitFor();
    check("notice: version 1's recommendations set aside, version 1 unchanged", /from version 1 (was|were) set aside; version 1 is unchanged/.test(await notice.innerText()), sq(await notice.innerText()));
    w = await ws();
    check("version 1 snapshot unchanged after preparing the next proposal", JSON.stringify(w.state.snapshots[0]) === v1Issued);
    await page.reload(); await page.waitForLoadState("networkidle").catch(() => {}); await sleep(1500);
    check("a reload doesn't reopen the confirmation", (await page.locator("[data-testid=approve-version-dialog]").count()) === 0);

    // 5. Recommendations: version 1's recommendations are history, collapsed, never in the working list.
    await go("/engagement/proposal?step=review");
    const hist = page.getByTestId("version-history");
    await hist.waitFor();
    check("history group collapsed by default", (await hist.evaluate((d) => d.open)) === false);
    const sum = sq(await hist.locator(":scope > summary").innerText());
    check("history summary counts version 1's set-aside recommendations", sum.includes(`From earlier versions (${v1Ids.length})`), sum);
    const allBtn = page.getByRole("button", { name: /All recommendations/ });
    if (await allBtn.count()) await allBtn.first().click();
    await sleep(600);
    // Every recommendation card on the page, outside the history group, is a working-list card.
    const outside = await page.locator("[id^=rec-]").evaluateAll((els) => els.filter((e) => !e.closest("[data-testid=version-history]")).map((e) => e.id.slice(4)));
    check("All recommendations view: none of version 1's recommendations is in the working list", outside.every((id) => !v1Ids.includes(id)), { workingCards: outside.length });
    await hist.locator(":scope > summary").click();
    await sleep(400);
    const g1 = sq(await page.getByTestId("version-history-1").innerText());
    check("history group names version 1 and its approval date, with its recommendations", /From version 1 \(approved /.test(g1) && V1_TITLES.every((t) => g1.includes(t)), g1.slice(0, 200));
    if (DEVICE === "mobile") check("Recommendations fit the phone width", await fits());
    await hist.scrollIntoViewIfNeeded();
    await shot("4-history");

    if (DEVICE === "mobile") throw "done";

    // 6. Share with the scripted connector: the share status says Update shared.
    await go("/firm-branding");
    await go("/engagement/proposal");
    const reg = await page.evaluate(async ([cb]) => (await fetch("/api/oauth/register", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ client_name: "Scripted MCP test client (stands in for Claude; PR 1 acceptance)", redirect_uris: [cb] }) })).json(), [CB]);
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
    await go("/engagement/proposal");
    await recheck();
    check("8b: share status reads Update shared", (await works()).includes("Update shared"), await works());
    await shot("5-shared");

    // 7. Claude's draft comes back: the same label on the draft card, Recommendations and the share status.
    await gate("c1", { step: "read the share and return the new proposal" });
    await go("/engagement/proposal");
    await recheck();
    await page.getByTestId("allocation-proposal").first().waitFor();
    const w1 = await works();
    const p1 = await where();
    check("8b: Draft returned on the draft card and Recommendations, and every label agrees (the share panel gives way to Review while a draft is back)", ["draft-card", "recommendations"].every((k) => p1.includes(`Draft returned@${k}`)) && w1.every((x) => x === "Draft returned"), p1);
    await page.getByTestId("claude-work").first().scrollIntoViewIfNeeded();
    await shot("6-draft-returned");
    await page.getByTestId("allocation-add").first().click(); await sleep(1500);
    await recheck();
    // Codex review of f8db097: adding Claude's own proposal is not a change to share back; the next step is approval.
    check("after adding Claude's draft, the next step is approval, not another share", /^Approve /.test(await nextLabel()), await nextLabel());
    const inc = page.getByTestId("include-all-eligible");
    await inc.first().click(); await sleep(800);
    const listed = sq(await page.getByTestId("include-all-list").innerText());
    check("Include all eligible lists none of version 1's recommendations", V1_TITLES.every((t) => !listed.includes(t)), listed.slice(0, 200));
    await page.getByTestId("include-all-confirm").click(); await sleep(1200);
    await page.getByTestId("approve-version").first().click(); await sleep(1200);
    await page.getByTestId("approve-version-confirm").click(); await sleep(2500);
    w = await ws();
    const v2 = w.state.snapshots.find((s) => s.version === 2);
    check("version 2 approved with only the new recommendations; version 1 unchanged", !!v2 && v2.inputs.recommendations.every((r) => !v1Ids.includes(r.id)) && JSON.stringify(w.state.snapshots.find((s) => s.version === 1)) === v1Issued, { v2: v2?.inputs.recommendations.length });

    // 8. O1: after approval, a target change Claude hasn't seen: share first, then approve version 3.
    await go("/engagement/proposal");
    await page.getByTestId("prepare-edit-targets").click(); await sleep(1000);
    await page.getByLabel("Target weight for Fixed Income, percent").fill("34");
    await page.getByLabel("Target weight for Cash & Equivalents, percent").fill("6");
    await page.getByLabel("Target weight for Cash & Equivalents, percent").blur();
    await sleep(1000);
    await go("/engagement/proposal");
    await recheck();
    check("O1: next step reads Share the update with Claude, then approve version 3", (await nextLabel()) === "Share the update with Claude, then approve version 3", await nextLabel());
    await page.getByTestId("next-step").first().scrollIntoViewIfNeeded().catch(() => {});
    await shot("7-o1");
    await page.getByTestId("next-go").click(); await sleep(800);
    R.clicks.o1ShareFromNextStep = 3;
    const sc = page.getByTestId("share-control");
    if (await sc.getByTestId("share-consent").count()) await sc.getByTestId("share-consent").check();
    await sc.getByTestId("proposal-primary").click(); await sleep(4000);
    await recheck();
    check("after sharing: next step reads Approve version 3", (await nextLabel()) === "Approve version 3", await nextLabel());
    const p2 = await where();
    check("8b: Update shared after the new update, on every label shown", p2.length >= 2 && p2.every((x) => x.startsWith("Update shared@")), p2);

    // 9. Revised: Claude's next draft after an earlier one. Out of date: then a change Claude hasn't seen.
    await gate("c2", { step: "read the new revision and return a revised proposal" });
    await go("/engagement/proposal");
    await recheck();
    const w2 = await works();
    check("8b: Revised on every surface for Claude's second draft", w2.length >= 2 && w2.every((x) => x === "Revised"), await where());
    await page.getByTestId("claude-work").first().scrollIntoViewIfNeeded();
    await shot("8-revised");
    await page.getByTestId("prepare-edit-targets").click(); await sleep(1000);
    await page.getByLabel("Target weight for Fixed Income, percent").fill("35");
    await page.getByLabel("Target weight for Cash & Equivalents, percent").fill("5");
    await page.getByLabel("Target weight for Cash & Equivalents, percent").blur();
    await sleep(1000);
    await go("/engagement/proposal");
    await recheck();
    const w3 = await works();
    check("8b: Out of date once the workspace changed after the draft", w3.length >= 2 && w3.every((x) => x === "Out of date"), await where());
    await shot("9-out-of-date");

    // 10. Codex review of #188: Claude's proposal after the latest approval is exempt from share-first only while the
    // advisor is taking it up. Undo the target change (the workspace is the revision Claude answered), add Claude's
    // draft (next step: approval), then edit one of its trade amounts (next step: share first).
    await page.getByTestId("prepare-edit-targets").click(); await sleep(1000);
    await page.getByLabel("Target weight for Fixed Income, percent").fill("34");
    await page.getByLabel("Target weight for Cash & Equivalents, percent").fill("6");
    await page.getByLabel("Target weight for Cash & Equivalents, percent").blur();
    await sleep(1000);
    await go("/engagement/proposal");
    await recheck();
    const w4 = await works();
    check("take-up: with the target change undone, Claude's second draft is Revised again", w4.length >= 1 && w4.every((x) => x === "Revised"), await where());
    const beforeAdd = new Set((await ws()).state.recommendations.map((r) => r.id));
    await page.getByTestId("allocation-add").first().click(); await sleep(1500);
    await recheck();
    check("take-up: after adding Claude's second draft, the next step is approval", /^Approve /.test(await nextLabel()), await nextLabel());
    w = await ws();
    const added = w.state.recommendations.filter((r) => !beforeAdd.has(r.id) && r.actionAmountUnit === "amount" && r.actionAmount > 0);
    note(`take-up: Claude's records added: ${added.length}`);
    const leg = added[0];
    await go("/recommendations");
    // Claude's trades sit in their group's card: open its trade details, then edit one trade.
    const closed = page.locator("[data-testid=trade-group-details][aria-expanded=false]");
    while (await closed.count()) { await closed.first().click(); await sleep(300); }
    // By the record's own card: version 2 holds an approved trade with the same title (Claude proposed the same trades).
    const card = page.locator(`[id="rec-${leg.id}"]`);
    check("take-up: the card edited is Claude's added record (one card)", (await card.count()) === 1, { id: leg.id, title: leg.title });
    await card.getByRole("button", { name: `Edit “${leg.title}”` }).click(); await sleep(800);
    const amt = page.getByLabel("Action amount", { exact: true });
    await amt.fill(String(Math.round(leg.actionAmount) + 1000));
    await page.getByRole("button", { name: "Save", exact: true }).click(); await sleep(1500);
    let saved = null;
    for (let i = 0; i < 20; i++) { w = await ws(); saved = w.state.recommendations.find((r) => r.id === leg.id)?.actionAmount; if (saved === Math.round(leg.actionAmount) + 1000) break; await sleep(500); }
    check("take-up: the edited amount is saved", saved === Math.round(leg.actionAmount) + 1000, { was: leg.actionAmount, now: saved });
    await go("/engagement/proposal");
    await recheck();
    check("take-up: after editing a trade Claude proposed, the next step is to share first", (await nextLabel()) === "Share the update with Claude, then approve version 3", await nextLabel());
    await page.getByTestId("next-step").first().scrollIntoViewIfNeeded().catch(() => {});
    await shot("10-edited-share-first");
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
