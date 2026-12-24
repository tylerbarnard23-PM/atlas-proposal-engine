// PR 4 acceptance (FINAL_UI_UX_POLISH_PLAN.md 8g, 8q, 8r, 8s; docs/roadmap/UI_POLISH_PR4_DRAFT_CLAIMS.md) on the built
// app, fictional Okafor household only, in a fresh browser on an isolated *.localhost origin with its own PGlite
// database. The scripted connector client (mcp.cjs via claude-gate.sh) stands in for Claude: no model calls. Its
// decision restates the draft's own trades (USD 325,000 / 274,904 / 267,337 / 7,567) and adds two invented figures:
// USD 12,345 in the strategy and USD 9,999 in one group's reason.
//   DEVICE=desktop|mobile node accept.cjs
const { chromium, devices } = require("playwright");
const crypto = require("node:crypto"), fs = require("node:fs"), path = require("node:path"), { execFileSync } = require("node:child_process");

const DEVICE = process.env.DEVICE ?? "desktop";
const O = process.env.ORIGIN ?? "http://pr4.localhost:3994";
const CB = "https://claude.ai/api/mcp/auth_callback";
const DIR = __dirname, OUT = path.join(DIR, "out"), CL = path.join(DIR, "claude"), SECRET = path.join(DIR, "secret");
const R = { device: DEVICE, origin: O, checks: [], errors: [], notes: [], files: {} };
const sq = (t) => String(t ?? "").replace(/\s+/g, " ").trim();
const save = () => fs.writeFileSync(path.join(OUT, `result-${DEVICE}.json`), JSON.stringify(R, null, 1));
const check = (id, pass, detail) => { R.checks.push({ id, pass: !!pass, detail }); console.log(`${pass ? "PASS" : "FAIL"} [${DEVICE}] ${id} ${JSON.stringify(detail ?? "").slice(0, 300)}`); save(); };
const note = (t) => { R.notes.push(t); console.log(t); save(); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const textOf = (pdf) => sq(execFileSync("pdftotext", ["-layout", pdf, "-"], { encoding: "utf8" }));
const HELD_S = "The household also saves USD 12,345 a year in fees.";
const HELD_G = "This keeps USD 9,999 more in bonds than the model needs.";
const EDITED = "The household also expects to pay lower fees.";
const EDITED_G = "This keeps the bond share at the model's level.";
const count = (t, part) => t.split(part).length - 1;
const TRADES = ["325,000", "274,904", "267,337", "7,567"];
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
  const fits = async () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
  const recheck = async () => { await page.evaluate(() => { dispatchEvent(new Event("focus")); document.dispatchEvent(new Event("visibilitychange")); }); await sleep(3000); };
  const ws = () => page.evaluate(() => {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i); let v; try { v = JSON.parse(localStorage.getItem(k)); } catch { continue; }
      const s = v?.state ?? v;
      if (s && Array.isArray(s.snapshots) && Array.isArray(s.recommendations)) return { key: k, state: s };
    }
    return null;
  });
  const download = async (testid, name) => {
    await go("/engagement/deliver/review");
    const btn = page.getByTestId(testid);
    if (!(await btn.isVisible())) { await page.locator("#previous-versions > summary").click(); await sleep(500); }
    await btn.scrollIntoViewIfNeeded();
    const dlp = page.waitForEvent("download", { timeout: 120000 });
    await btn.click();
    const d = await dlp;
    const file = path.join(OUT, `${DEVICE}-${name}.pdf`);
    await d.saveAs(file);
    R.files[name] = path.basename(file);
    return file;
  };
  const approveVersion = async () => {
    await go("/engagement/proposal?step=review");
    await page.getByTestId("approve-version").first().click(); await sleep(1200);
    await page.getByTestId("approve-version-dialog").waitFor();
    await page.getByTestId("approve-version-confirm").click(); await sleep(2500);
  };

  try {
    // 1. Restore the fictional backup (version 1 approved), issue version 1, then prepare the next proposal.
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
    await go("/engagement/deliver/review");
    const dlp = page.waitForEvent("download", { timeout: 120000 }).catch(() => null);
    await page.getByTestId("client-proposal-1").click();
    check("version 1 client proposal issues", !!(await dlp));
    await sleep(1500);
    await go("/engagement/deliver/review");
    await page.getByTestId("prepare-next-proposal").click();
    await page.locator("[data-testid=approve-version-dialog]").waitFor();
    await page.locator("[data-testid=start-new-proposal-confirm]").click();
    await page.locator("[data-testid=new-proposal-started]").waitFor();

    // 2. Share with the scripted connector.
    await go("/firm-branding");
    await go("/engagement/proposal");
    const reg = await page.evaluate(async ([cb]) => (await fetch("/api/oauth/register", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ client_name: "Scripted MCP test client (stands in for Claude; PR 4 acceptance)", redirect_uris: [cb] }) })).json(), [CB]);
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

    // 3. Claude's draft comes back: the card marks only the two invented figures (8q), and says what to do.
    await gate("c1", { step: "read the share and return the decision with two invented figures" });
    await go("/engagement/proposal");
    await recheck();
    const card = page.getByTestId("allocation-proposal").first();
    await card.waitFor();
    const marks = await card.locator("mark[data-figure=unmatched]").evaluateAll((els) => els.map((e) => e.textContent.trim()));
    note(`marked figures: ${JSON.stringify(marks)}`);
    check("8q: the card marks USD 12,345 and USD 9,999, where they are written", marks.some((m) => m.includes("12,345")) && marks.some((m) => m.includes("9,999")), marks);
    check("8q: none of the draft's own trade amounts is marked", !marks.some((m) => TRADES.some((t) => m.includes(t))), marks);
    const unmatched = sq(await card.getByTestId("allocation-unmatched").innerText().catch(() => ""));
    check("8q: the warning names both figures and says what to do", /12,345/.test(unmatched) && /9,999/.test(unmatched) && /Edit the sentence, or check the figure's source/.test(unmatched) && /prints in the advisor record only/.test(unmatched), unmatched);
    const cardText = sq(await card.innerText());
    check("8q: the trade amounts are counted as restating this draft's own trades, not unsupported", /restate this draft's own trades/.test(cardText) && !TRADES.some((t) => unmatched.includes(t)), (cardText.match(/[^.]*restate this draft's own trades[^.]*\./) ?? [""])[0]);
    const main = sq(await page.locator("main").innerText());
    check("8s: the phase line reads Draft returned — nothing added yet.", main.includes("Draft returned — nothing added yet."), (main.match(/.{0,40}nothing added yet.{0,20}/) ?? [""])[0]);
    check("8r: no '(0 steps)' and no empty steps list", !/\(0 steps?\)/.test(main) && (await page.locator("details ol:empty").count()) === 0);
    if (DEVICE === "mobile") check("draft card fits the phone width", await fits());
    const first = card.locator("mark[data-figure=unmatched]").first();
    await first.scrollIntoViewIfNeeded().catch(() => {});
    await shot("1-card-marked-figure");
    await card.getByTestId("allocation-unmatched").scrollIntoViewIfNeeded().catch(() => {});
    await shot("2-card-warning");

    // 4. Add, then approve version 2.
    await card.getByTestId("allocation-add").click(); await sleep(1500);
    await recheck();
    await approveVersion();
    let w = await ws();
    const v2 = w.state.snapshots.find((s) => s.version === 2);
    check("version 2 approved", !!v2);
    const heldIn = (v2?.inputs.recommendations ?? []).filter((r) => (r.heldSentences ?? []).length).map((r) => r.heldSentences);
    check("version 2 freezes the held sentences with their records", JSON.stringify(heldIn).includes(HELD_S) && JSON.stringify(heldIn).includes(HELD_G), heldIn);
    const v2Frozen = JSON.stringify(v2);

    // 5. Recommendations: the note names each held sentence, on the strategy card and on the group card (8g).
    await go("/engagement/proposal?step=review");
    const notes = await page.getByTestId("rec-held-sentences").evaluateAll((els) => els.filter((e) => e.offsetParent !== null).map((e) => e.textContent.replace(/\s+/g, " ").trim()));
    note(`held notes: ${JSON.stringify(notes)}`);
    check("8g: Recommendations names the strategy's held sentence", notes.some((t) => t.includes(HELD_S)), notes);
    check("8g: Recommendations names the group's held sentence on its group card", notes.some((t) => t.includes(HELD_G)), notes);
    if (DEVICE === "mobile") check("Recommendations fits the phone width", await fits());
    const sNote = page.getByTestId("rec-held-sentences").filter({ hasText: "12,345" }).first();
    await sNote.scrollIntoViewIfNeeded(); await shot("3-recommendations-held-note");
    const gNote = page.getByTestId("rec-held-sentences").filter({ hasText: "9,999" }).first();
    if (await gNote.count()) { await gNote.scrollIntoViewIfNeeded(); await shot("4-group-held-note"); }

    // 6. Version 2's client proposal leaves both sentences out and keeps the trades; the advisor record lists them.
    const c2 = textOf(await download("client-proposal-2", "v2-client"));
    check("v2 client PDF: neither invented figure prints", !c2.includes("12,345") && !c2.includes("9,999"));
    check("v2 client PDF: the rest of each reason still prints, trade amounts included", c2.includes("325,000") && c2.includes("274,904") && /largest position/.test(c2));
    const r2 = textOf(await download("advisor-record-2", "v2-record"));
    check("v2 advisor record: lists each held sentence as not in the client proposal", r2.includes("Not in the client proposal (a figure Stratovell couldn't match)") && r2.includes("12,345") && r2.includes("9,999"));

    // 7. Edit the strategy's sentence from its note; the note goes, and version 3 prints the edited sentence.
    await go("/engagement/proposal?step=review");
    await page.getByTestId("rec-held-sentences").filter({ hasText: "12,345" }).first().getByRole("button", { name: "Edit" }).click();
    const box = page.getByLabel("Rationale", { exact: true });
    await box.waitFor();
    const before = await box.inputValue();
    check("Edit opens the record holding the sentence", before.includes(HELD_S));
    await box.fill(before.replace(HELD_S, EDITED));
    await page.getByRole("button", { name: "Save", exact: true }).click(); await sleep(1500);
    const after = await page.getByTestId("rec-held-sentences").evaluateAll((els) => els.filter((e) => e.offsetParent !== null).map((e) => e.textContent.replace(/\s+/g, " ").trim()));
    check("after the edit, the strategy's note is gone and the group's stays", !after.some((t) => t.includes("12,345")) && after.some((t) => t.includes(HELD_G)), after);
    // The group's note: Edit opens the leg the card's explanation comes from; after it, the card and the note agree.
    await page.getByTestId("rec-held-sentences").filter({ hasText: "9,999" }).first().getByRole("button", { name: "Edit" }).click();
    await box.waitFor();
    const gBefore = await box.inputValue();
    check("the group's Edit opens the leg whose reason the card shows", gBefore.includes(HELD_G));
    await box.fill(gBefore.replace(HELD_G, EDITED_G));
    await page.getByRole("button", { name: "Save", exact: true }).click(); await sleep(1500);
    const after2 = await page.getByTestId("rec-held-sentences").evaluateAll((els) => els.filter((e) => e.offsetParent !== null).length);
    const why = sq(await page.getByTestId("trade-group-why").filter({ hasText: "largest position" }).first().innerText());
    check("after editing the group's leg, no held note remains and the card shows the edited reason", after2 === 0 && why.includes(EDITED_G), { after2, why });
    await approveVersion();
    w = await ws();
    check("version 3 approved", !!w.state.snapshots.find((s) => s.version === 3));
    const c3 = textOf(await download("client-proposal-3", "v3-client"));
    check("v3 client PDF: prints both edited sentences and neither invented figure", c3.includes(EDITED) && c3.includes(EDITED_G) && !c3.includes("9,999") && !c3.includes("12,345"));
    note(`group 2 reason printed: v2 ${count(c2, "the largest position")}, v3 ${count(c3, "the largest position")}`);
    check("v3 client PDF: the edited group's reason prints as often as in version 2 (not once per leg)", count(c3, "the largest position") === count(c2, "the largest position"), { v2: count(c2, "the largest position"), v3: count(c3, "the largest position") });
    await go("/engagement/deliver/review"); await shot("5-deliver-v3");
    w = await ws();
    check("version 2 snapshot unchanged at the end", JSON.stringify(w.state.snapshots.find((s) => s.version === 2)) === v2Frozen);
  } catch (e) {
    R.crash = String(e?.message ?? e).slice(0, 800);
    console.error("CRASH", R.crash);
    await shot("crash").catch(() => {});
  }
  check("no page errors", R.errors.length === 0, R.errors);
  R.failed = R.checks.filter((c) => !c.pass).length; save();
  console.log(`DONE checks=${R.checks.length} failed=${R.failed}`);
  await browser.close();
})();
