// Release-candidate acceptance (docs/roadmap/RELEASE_CANDIDATE_UI_POLISH.md, Phase 3): the fictional Okafor journey
// after statement import and discovery (discovery.cjs), on an isolated *.localhost build with a disposable PostgreSQL
// database, with a scripted MCP test client standing in for Claude. Nothing here calls Claude.
//   Part A (the 22 Dec journey): preparation, consent, initial and revised proposals, Microsoft Keep, reject/reopen,
//   approval and version 1 with both PDFs.
//   Part B: an answer changes after version 1 (the readiness pill), the next proposal with two unsupported figures,
//   version 2, version 3 with a punctuation-only edit, a real correction and a confirmed source, reprints and
//   fingerprints of the earlier versions, a named client backup restored on a fresh origin, then Stop sharing.
// usage: node journey-rc.cjs <rc|base> <desktop|phone>   (ORIGIN, STATE, OUT env). rc = the integrated candidate,
// base = main (production's code); the steps are the same, only the controls PR 1-7 changed differ.
const { chromium, devices } = require("playwright");
const crypto = require("node:crypto"), fs = require("node:fs"), path = require("node:path"), { execFileSync } = require("node:child_process");

const [VARIANT, VP] = process.argv.slice(2);
const O = process.env.ORIGIN, RAW = O.replace(/\/\/[^/:]+/, "//127.0.0.1");
const OUT = process.env.OUT; fs.mkdirSync(OUT, { recursive: true });
const CB = "https://claude.ai/api/mcp/auth_callback";
const ctxOpts = VP === "phone" ? { ...devices["iPhone 13"], acceptDownloads: true } : { viewport: { width: 1440, height: 900 }, acceptDownloads: true };
const M = { variant: VARIANT, viewport: VP, clicks: {}, checks: [], statuses: [], errors: [], notes: [], files: [] };
let phase = "setup";
const tag = `[${VARIANT}/${VP}]`;
const check = (id, pass, detail) => { M.checks.push({ id, pass: !!pass, detail }); console.log(`${tag} ${pass ? "PASS" : "FAIL"} ${id} ${JSON.stringify(detail ?? "").slice(0, 400)}`); };
const note = (t) => { M.notes.push(t); console.log(`${tag} ${t}`); };
const squash = (t) => String(t ?? "").replace(/\s+/g, " ").trim();
const RC = VARIANT === "rc";
const textOf = (pdf) => squash(execFileSync("pdftotext", ["-layout", pdf, "-"], { encoding: "utf8" }));
const HELD_S = "The household also saves USD 12,345 a year in fees.";
const HELD_S_PUNCT = "The household also saves USD 12,345, a year in fees!";
const HELD_G = "This keeps USD 9,999 more in bonds than the model needs.";
const EDITED = "The household also expects to pay lower fees.";
const LIST_NAME = "Okafor household review 2027 (fictional)";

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
  // The next proposal (version 2): the same trades, with two figures Stratovell can't match (PR 4, 8q).
  if (variant === "next") { groups[1] = { ...groups[1], title: "Reduce Holding 1 gradually into fixed income (next review)", rationale: `${groups[1].rationale} ${HELD_G}` }; }
  return {
    share_revision: revisionIn(rd.get_scope_overview.texts), outcome: "propose_changes",
    headline: variant === "v1" ? "Move toward the 60/35/5 target across both accounts" : variant === "next" ? "Next review: keep to the 60/35/5 target from current holdings" : "Revised: reach the target without selling the retained position",
    rationale: `Scripted test client (not Claude). The reviewed brief and the advisor's recorded 60/35/5 target call for less equity. The tax-deferred account is used first. Cost basis is not recorded, so no gain is estimated.${variant === "next" ? ` ${HELD_S}` : ""}`,
    proposed_weights: [{ asset_class: "equity", pct: 60 }, { asset_class: "fixed_income", pct: 35 }, { asset_class: "cash", pct: 5 }],
    client_basis: ["client.objectives", "client.time_horizon", "client.liquidity", "risk.overall", "client.concentrations", "client.tax_sensitivity", ...(variant === "v1" ? [] : ["client.securities_to_retain"])].map((r) => ({ ref: cite(r), supports: "Reviewed by the advisor; the decision rests on it." })),
    uncertainties: ["Cost basis is not recorded, so the tax cost of the taxable sales is unknown."],
    alternative: { summary: "Reach the target over two tax years instead of now.", weights: [{ asset_class: "equity", pct: 70 }, { asset_class: "fixed_income", pct: 25 }, { asset_class: "cash", pct: 5 }] },
    groups,
  };
}

// Part B (see the header). Runs after version 1 is approved and both its PDFs are downloaded.
async function partB({ page, ctx, browser, token, files, click, fill, go, main, shot, status, setPhase }) {
  const ws = () => page.evaluate(() => {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i); let v; try { v = JSON.parse(localStorage.getItem(k)); } catch { continue; }
      const s = v?.state ?? v;
      if (s && Array.isArray(s.snapshots) && Array.isArray(s.recommendations)) return { key: k, state: s };
    }
    return null;
  });
  const snap = async (n) => { const w = await ws(); const s = w?.state.snapshots.find((x) => x.version === n); return s ? JSON.stringify(s) : null; };
  const download = async (testid, name) => {
    await go("/engagement/deliver/review", false);
    const btn = page.getByTestId(testid);
    if (!(await btn.isVisible()) && (await page.locator("#previous-versions > summary").count())) { await click(page.locator("#previous-versions > summary")); }
    await btn.scrollIntoViewIfNeeded();
    const dlp = page.waitForEvent("download", { timeout: 120000 });
    await click(btn);
    const d = await dlp;
    const f = path.join(OUT, `${VARIANT}-${VP}-${name}.pdf`);
    await d.saveAs(f);
    M.files.push({ name, file: path.basename(f), bytes: fs.statSync(f).size });
    return f;
  };
  const approve = async () => {
    await go("/recommendations");
    if (await page.getByTestId("include-all-eligible").count()) { await click(page.getByTestId("include-all-eligible")); if (await page.getByTestId("include-all-confirm").count()) await click(page.getByTestId("include-all-confirm")); }
    await click(page.getByTestId("approve-version").first());
    await page.getByTestId("approve-version-dialog").waitFor();
    const inc = page.getByTestId("approve-version-include");
    if ((await inc.count()) && !(await inc.isChecked())) await click(inc);
    const dlg = squash(await page.getByTestId("approve-version-dialog").innerText());
    const ok = (await page.getByTestId("approve-version-confirm").count()) === 1;
    if (ok) await click(page.getByTestId("approve-version-confirm"));
    await page.waitForTimeout(2500);
    return { ok, dlg: dlg.slice(0, 400) };
  };
  const heldNotes = async () => page.getByTestId("rec-held-sentences").evaluateAll((els) => els.filter((e) => e.offsetParent !== null).map((e) => e.textContent.replace(/\s+/g, " ").trim()));
  const editRationale = async (opener, from, to) => {
    await click(opener);
    const box = page.getByLabel("Rationale", { exact: true });
    await box.waitFor();
    const before = await box.inputValue();
    await box.fill(before.replace(from, to)); M.clicks[curPhase()] = (M.clicks[curPhase()] || 0) + 1;
    await click(page.getByRole("button", { name: "Save", exact: true }));
    await page.waitForTimeout(1500);
    return before.includes(from);
  };
  let cur = "after-v1"; const curPhase = () => cur; const ph = (p) => { cur = p; setPhase(p); };

  // B0. What version 1 is now: its frozen record and both PDFs' text.
  const v1Frozen = await snap(1);
  const v1Client = files.find((x) => /Wealth_Proposal|client/i.test(x.f)), v1Record = files.find((x) => /Advisor_Record|record/i.test(x.f));
  const v1ClientText = v1Client ? textOf(path.join(OUT, v1Client.f)) : "", v1RecordText = v1Record ? textOf(path.join(OUT, v1Record.f)) : "";
  check("version 1 is frozen in the workspace", !!v1Frozen, "");

  // B1. The client's time horizon changes after version 1 (12 to 15 years). Before sharing it, the next step and the
  //     readiness pill both say to share the update (8m / Phase 2 item 3).
  ph("change-after-v1");
  await go("/engagement/client/goals");
  if (await page.getByTestId("mode-guided").count()) await click(page.getByTestId("mode-guided"));
  const G = page.getByTestId("discovery-guided");
  await click(page.getByTestId("guided-edit-timeHorizon"));
  await fill(G.getByLabel("YEARS"), "15");
  for (let i = 0; i < 3 && (await G.getAttribute("data-done")) !== "true" && (await page.getByTestId("guided-confirm").count()); i++) await click(page.getByTestId("guided-confirm"));
  check("the time-horizon change completes in the guided questionnaire", (await G.getAttribute("data-done")) === "true", "");
  const sB1 = await status("12. answer changed after version 1, not shared");
  await shot("12-changed-after-v1");
  if (RC) check("readiness pill and next step agree: share the update first", /Update to share with Claude/.test(sB1.pill) && /Share the update/i.test(sB1.next + " " + sB1.nextTodo), { pill: sB1.pill, next: sB1.next });
  else note(`baseline pill after the change: "${sB1.pill}", next: "${sB1.next}"`);

  // B2. Prepare the next proposal (version 2 starts from current holdings), then share the update.
  ph("next-proposal");
  await go("/engagement/deliver/review");
  if (await page.getByTestId("prepare-next-proposal").count()) {
    await click(page.getByTestId("prepare-next-proposal"));
  } else {
    await go("/recommendations");
    if (await page.getByTestId("start-new-proposal-open").count()) await click(page.getByTestId("start-new-proposal-open"));
  }
  await page.getByTestId("start-new-proposal-confirm").waitFor({ timeout: 15000 }).catch(() => {});
  if (await page.getByTestId("start-new-proposal-confirm").count()) await click(page.getByTestId("start-new-proposal-confirm"));
  await page.waitForTimeout(1500);
  check("the next proposal starts", (await page.getByTestId("new-proposal-started").count()) > 0 || /new proposal/i.test(await main()), "");
  await go("/engagement/proposal");
  if (await page.getByTestId("share-consent").count()) await click(page.getByTestId("share-consent"));
  if (await page.getByTestId("proposal-primary").count()) await click(page.getByTestId("proposal-primary"));
  await page.waitForTimeout(3000);
  await status("13. next proposal, update shared");

  // B3. Claude (test client) reads and returns the next proposal with two unsupported figures.
  const r3 = await reads(token);
  check("Claude reads the 15-year horizon", /15/.test(r3.get_client_evidence.texts.join("\n")), "");
  const a3 = await call(token, "propose_allocation", decision(r3, "next"));
  check("next proposal accepted by Stratovell", !a3.isError, a3.texts.join(" ").slice(0, 200));
  await page.evaluate(() => { window.dispatchEvent(new Event("focus")); });
  await status("14. next proposal returned");
  await go("/engagement/proposal");
  const card = page.getByTestId("allocation-proposal").first();
  await card.waitFor();
  const marks = await card.locator("mark[data-figure=unmatched]").evaluateAll((els) => els.map((e) => e.textContent.trim()));
  const unmatched = squash(await card.getByTestId("allocation-unmatched").innerText().catch(() => ""));
  if (RC) {
    check("the draft card marks USD 12,345 and USD 9,999 where they are written", marks.some((m) => m.includes("12,345")) && marks.some((m) => m.includes("9,999")), marks);
    check("the card says to correct the figure or confirm its source, without naming a page", /Correct the figure, or confirm its source once you have checked it/.test(unmatched) && /advisor record only/.test(unmatched), unmatched.slice(0, 300));
  } else note(`baseline card: marks ${JSON.stringify(marks)}; warning "${unmatched.slice(0, 200)}"`);
  await card.locator("mark[data-figure=unmatched]").first().scrollIntoViewIfNeeded().catch(() => {});
  await shot("14-next-draft-figures");

  // B4. Add it and approve version 2. Its client PDF leaves the unsupported sentences out; the record keeps them.
  ph("approve-v2");
  await go("/engagement/proposal", false);
  await click(page.getByTestId("allocation-add").first());
  await page.waitForTimeout(1500);
  const ap2 = await approve();
  check("version 2 approved", ap2.ok && !!(await snap(2)), ap2.dlg);
  const v2Frozen = await snap(2);
  const c2 = textOf(await download("client-proposal-2", "v2-client"));
  const r2 = textOf(await download("advisor-record-2", "v2-record"));
  const printed2 = { s: c2.includes("12,345"), g: c2.includes("9,999") };
  M.unsupported = { v2ClientPrints: printed2 };
  if (RC) {
    check("v2 client PDF: neither unsupported figure prints", !printed2.s && !printed2.g, printed2);
    check("v2 advisor record: both unsupported sentences, marked not in the client proposal", r2.includes("Not in the client proposal (a figure Stratovell couldn't match)") && r2.includes("12,345") && r2.includes("9,999"), "");
  } else note(`baseline v2 client PDF prints the unsupported figures: ${JSON.stringify(printed2)}`);

  // B5. Version 3 preparation. A punctuation-only edit leaves the figure held; a real correction releases the edited
  //     sentence; the group's figure is released only by a deliberate confirmation of its source.
  ph("prepare-v3");
  await go("/engagement/proposal?step=review");
  if (RC) {
    const n0 = await heldNotes();
    check("Recommendations names both held sentences", n0.some((t) => t.includes(HELD_S)) && n0.some((t) => t.includes(HELD_G)), n0);
    await shot("15-held-notes");
    const opened = await editRationale(page.getByTestId("rec-held-sentences").filter({ hasText: "12,345" }).first().getByRole("button", { name: "Edit" }), HELD_S, HELD_S_PUNCT);
    const n1 = await heldNotes();
    check("a punctuation-only edit leaves USD 12,345 held (still named, not released)", opened && n1.some((t) => t.includes("12,345")), n1);
    await shot("16-punctuation-edit-still-held");
    await editRationale(page.getByTestId("rec-held-sentences").filter({ hasText: "12,345" }).first().getByRole("button", { name: "Edit" }), HELD_S_PUNCT, EDITED);
    const n2 = await heldNotes();
    check("a real correction clears the strategy's note; the group's stays", !n2.some((t) => t.includes("12,345")) && n2.some((t) => t.includes("9,999")), n2);
    const gNote = page.getByTestId("rec-held-sentences").filter({ hasText: "9,999" }).first();
    await click(gNote.getByTestId("rec-held-confirm"));
    const cdlg = squash(await page.getByTestId("rec-held-confirm-dialog").innerText().catch(() => ""));
    await shot("17-confirm-source-dialog");
    await click(page.getByTestId("rec-held-confirm-yes"));
    await page.waitForTimeout(1200);
    const n3 = await heldNotes();
    check("Confirm source (with its confirmation step) clears the group's note", n3.length === 0 && cdlg.length > 0, { n3, dialog: cdlg.slice(0, 200) });
  } else {
    const opener = page.locator('[id^="rec-"]').filter({ hasText: "12,345" }).getByRole("button", { name: /^Edit/ }).first();
    const opened = (await opener.count()) ? await editRationale(opener, HELD_S, EDITED) : false;
    note(`baseline v3 preparation: edited the strategy sentence through its card: ${opened}`);
  }
  const ap3 = await approve();
  check("version 3 approved", ap3.ok && !!(await snap(3)), ap3.dlg);
  const c3 = textOf(await download("client-proposal-3", "v3-client"));
  const r3t = textOf(await download("advisor-record-3", "v3-record"));
  if (RC) {
    check("v3 client PDF: the corrected sentence and the confirmed figure print; USD 12,345 does not", c3.includes(EDITED) && c3.includes("9,999") && !c3.includes("12,345"), { edited: c3.includes(EDITED), confirmed: c3.includes("9,999"), held: c3.includes("12,345") });
    check("v3 advisor record keeps Claude's originals: corrected and source-confirmed", r3t.includes("Corrected by the advisor") && r3t.includes("12,345") && r3t.includes("Source confirmed by the advisor") && r3t.includes("9,999"), "");
  } else note(`baseline v3 client PDF: edited ${c3.includes(EDITED)}, 12,345 ${c3.includes("12,345")}, 9,999 ${c3.includes("9,999")}`);
  await go("/engagement/deliver/review", false); await shot("18-deliver-v3");

  // B6. Earlier versions are unchanged: frozen records, and reprints of version 1 read as the originals.
  ph("history");
  check("version 1's frozen record (fingerprint included) is unchanged after versions 2 and 3", (await snap(1)) === v1Frozen, "");
  check("version 2's frozen record is unchanged after version 3", (await snap(2)) === v2Frozen, "");
  const rc1 = textOf(await download("client-proposal-1", "v1-client-reprint"));
  const rr1 = textOf(await download("advisor-record-1", "v1-record-reprint"));
  // Each copy carries its own issue or generation time; everything else (figures, wording, fingerprint) must match.
  const stamp = /[A-Z][a-z]{2} \d{1,2}, \d{4}, \d{1,2}:\d{2} [AP]M/g;
  const same = (a, b) => a.replace(stamp, "<time>") === b.replace(stamp, "<time>");
  const fp = (t) => (t.match(/Fingerprint ([0-9a-f]{8,})/) ?? [])[1] ?? null;
  check("version 1's fingerprint prints the same on the reprint", !!fp(v1RecordText) && fp(rr1) === fp(v1RecordText), { original: fp(v1RecordText), reprint: fp(rr1) });
  check("version 1 client reprint reads as the original", !!v1ClientText && same(rc1, v1ClientText), { original: v1ClientText.length, reprint: rc1.length });
  check("version 1 advisor record reprint reads as the original", !!v1RecordText && same(rr1, v1RecordText), { original: v1RecordText.length, reprint: rr1.length });

  // B7. Backup with a custom client-list name, restored as a new client on a fresh origin.
  ph("backup");
  await go("/clients");
  const menu = async () => { await click(page.locator("[data-testid=client-menu]:visible").first()); };
  await menu();
  await click(page.locator("[data-testid=client-rename]:visible"));
  await fill(page.getByTestId("rename-input"), LIST_NAME);
  await click(page.getByTestId("rename-save"));
  await menu();
  const dlp = page.waitForEvent("download", { timeout: 60000 });
  await click(page.locator("[data-testid=client-backup]:visible"));
  const bf = path.join(OUT, `${VARIANT}-${VP}-backup.json`);
  await (await dlp).saveAs(bf);
  const bj = JSON.parse(fs.readFileSync(bf, "utf8"));
  const bSnaps = (bj.workspace?.snapshots ?? bj.state?.snapshots ?? []).length;
  M.backup = { listName: bj.listName ?? null, format: bj.format, keys: Object.keys(bj) };
  if (RC) check("the backup carries the custom client-list name", bj.listName === LIST_NAME, M.backup);
  else note(`baseline backup: ${JSON.stringify(M.backup)}`);
  const rctx = await browser.newContext({ ...ctxOpts });
  const rp = await rctx.newPage(); rp.setDefaultTimeout(30000);
  rp.on("pageerror", (e) => M.errors.push("restore: " + String(e.message).slice(0, 300)));
  const RO = O.replace(/\/\/([^.:/]+)/, "//$1-restore");
  await rp.goto(RO + "/clients", { waitUntil: "networkidle" }); await rp.waitForTimeout(800);
  await rp.setInputFiles("[data-testid=clients-restore-file]", bf); await rp.waitForTimeout(1500);
  const rdlg = squash(await rp.locator("[data-testid=restore-dialog]").innerText().catch(() => ""));
  const offered = (await rp.getByTestId("restore-confirm").count()) && (await rp.getByTestId("restore-confirm").isEnabled());
  if (offered) { await rp.getByTestId("restore-confirm").click(); await rp.waitForTimeout(2000); }
  await rp.goto(RO + "/clients", { waitUntil: "networkidle" }); await rp.waitForTimeout(800);
  const list = squash(await rp.getByTestId("clients-list").innerText().catch(() => ""));
  await rp.screenshot({ path: path.join(OUT, `${VARIANT}-${VP}-19-restored-list.png`) });
  await rp.locator("[data-testid=client-open]:visible").first().click().catch(() => {}); await rp.waitForTimeout(1500);
  await rp.goto(RO + "/engagement/deliver/review", { waitUntil: "networkidle" }); await rp.waitForTimeout(1200);
  const rdv = squash(await rp.locator("main").innerText());
  const rsnap = await rp.evaluate(() => { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); let v; try { v = JSON.parse(localStorage.getItem(k)); } catch { continue; } const s = v?.state ?? v; if (s && Array.isArray(s.snapshots) && s.snapshots.length) return JSON.stringify(s.snapshots.find((x) => x.version === 1) ?? null); } return null; });
  await rp.screenshot({ path: path.join(OUT, `${VARIANT}-${VP}-20-restored-deliver.png`), fullPage: VP !== "phone" });
  await rctx.close();
  check("the backup restores as a new client on a fresh origin", !!offered, rdlg.slice(0, 200));
  if (RC) check("the restored client keeps its custom list name", list.includes(LIST_NAME), list.slice(0, 200));
  else note(`baseline restored list: ${list.slice(0, 200)}`);
  check("the restored client has versions 1 to 3 and version 1's frozen record unchanged", /Version 3/.test(rdv) && rsnap === v1Frozen, { v3: /Version 3/.test(rdv), v1Same: rsnap === v1Frozen, snapshotsInBackup: bSnaps });
  await go("/engagement/deliver/review", false);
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
    const pill = (await page.getByTestId("readiness-pill").count()) ? squash(await page.getByTestId("readiness-pill").first().innerText()) : "";
    const row = { label, status: st.slice(0, 200), line, next, nextTodo, share, pill };
    M.statuses.push(row); console.log(`${tag} STATUS ${label}: ${JSON.stringify(row).slice(0, 600)}`);
    return row;
  };

  // 0. First view of Proposal: the next step never asks for an approval before anything exists.
  const s0 = await status("0. before any recommendation");
  check("next step does not ask to approve before a recommendation exists", !/approve/i.test(s0.nextTodo + " " + s0.next), s0);
  await shot("01-proposal-start");

  // 1. Proposal preparation: tax treatment, targets, funding (and, where offered, cost basis in bulk).
  phase = "prepare";
  if (true) {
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
  if (false) { const b = page.getByRole("button", { name: /^Confirm Cash & Money Market/ }); for (let i = 0; i < 3 && (await b.count()); i++) await click(b.first()); }
  await page.waitForTimeout(800);
  await shot("03-targets");
  await go("/engagement/proposal");
  if (true) {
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
  if (true) {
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
  if (RC) {
    // PR 2 (backlog 2): Reject and Reopen are one click each on the trade's own card, which stays where it was. A
    // rejected leg still blocks its whole trade group and Approve version still refuses it; Reopen approves nothing.
    phase = "integrity";
    const pendingOnDeliver = async () => { await go("/engagement/deliver/review", false); const n = page.getByTestId("deliver-pending-approvals"); return (await n.count()) ? squash(await n.innerText()) : ""; };
    const n = (t) => Number((t.match(/^(\d+)/) ?? [])[1] ?? NaN);
    const before = await pendingOnDeliver();
    await go("/recommendations");
    const g = page.getByTestId("trade-group").first();
    const gTitle = squash(await g.getByTestId("trade-group-title").innerText());
    await click(g.getByTestId("trade-group-details"));
    const rej = g.getByTestId("rec-reject").first();
    const legName = (await rej.getAttribute("aria-label")).replace(/^Reject /, "");
    await click(rej);
    await page.waitForTimeout(800);
    const blocked = page.getByTestId("trade-group-blocked");
    check("rejecting one leg (one click on its card) blocks its trade group", (await blocked.count()) >= 1, { group: gTitle, leg: legName, blocked: (await blocked.count()) ? squash(await blocked.first().innerText()) : "" });
    const reopenBtn = g.getByTestId("rec-reopen");
    check("the rejected card stays in place and offers Reopen", (await reopenBtn.count()) === 1, "");
    await shot("08c-group-leg-rejected");
    await click(page.getByTestId("approve-version"));
    const reasons = (await page.getByTestId("approve-version-reasons").count()) ? squash(await page.getByTestId("approve-version-reasons").innerText()) : "";
    check("Approve version refuses a trade group with a rejected leg", /can.t be approved in part/i.test(reasons) && !(await page.getByTestId("approve-version-confirm").count()), reasons.slice(0, 300));
    await shot("08d-approve-refused");
    await click(page.getByTestId("approve-version-close"));
    await click(g.getByTestId("rec-reopen"));
    await page.waitForTimeout(1000);
    check("Reopen (one click) puts the trade back where it was and unblocks the group", (await page.getByTestId("trade-group-blocked").count()) === 0, "");
    await shot("08f-reopened-in-place");
    const afterReopen = await pendingOnDeliver();
    const dv0 = await main();
    check("Reopen approves nothing: no version approved and every trade still waits", /No version approved yet/.test(dv0) && n(afterReopen) === n(before), { before, afterReopen });
  } else {
    // Correction round (22 Dec): a rejected leg blocks its whole trade group; reopening it approves nothing; Deliver
    // points to the one approval flow. The complete group is then approved with the version below.
    phase = "integrity";
    const pendingOnDeliver = async () => { await go("/engagement/deliver/review", false); const n = page.getByTestId("deliver-pending-approvals"); return (await n.count()) ? squash(await n.innerText()) : ""; };
    const before = await pendingOnDeliver();
    await go("/recommendations");
    const g = page.getByTestId("trade-group").first();
    const gTitle = squash(await g.getByTestId("trade-group-title").innerText());
    await click(g.getByTestId("trade-group-details"));
    const leg = g.getByTestId("rec-details").first();
    await click(leg.locator("summary").first());
    const rej = leg.getByRole("button", { name: /^Reject / });
    const legName = (await rej.getAttribute("aria-label")).replace(/^Reject /, "");
    await click(rej);
    await click(page.getByRole("button", { name: "Reject recommendation" }).first());
    await page.waitForTimeout(800);
    const blocked = page.getByTestId("trade-group-blocked");
    check("rejecting one leg blocks its trade group", (await blocked.count()) >= 1, { group: gTitle, leg: legName, blocked: (await blocked.count()) ? squash(await blocked.first().innerText()) : "" });
    await shot("08c-group-leg-rejected");
    await click(page.getByTestId("approve-version"));
    const reasons = (await page.getByTestId("approve-version-reasons").count()) ? squash(await page.getByTestId("approve-version-reasons").innerText()) : "";
    check("Approve version refuses a trade group with a rejected leg", /can.t be approved in part/i.test(reasons) && !(await page.getByTestId("approve-version-confirm").count()), reasons.slice(0, 300));
    await shot("08d-approve-refused");
    await click(page.getByTestId("approve-version-close"));
    const during = await pendingOnDeliver();
    const dv0 = await main();
    check("no version was approved and Deliver names what waits, linking to Proposal", /No version approved yet/.test(dv0) && /wait/.test(during) && (await page.getByTestId("deliver-pending-approvals").getByRole("link", { name: "Approve them in Proposal" }).count()) === 1, { before, during });
    await shot("08e-deliver-pending");
    await click(page.getByTestId("deliver-pending-approvals").getByRole("link", { name: "Approve them in Proposal" }));
    await page.waitForTimeout(1500);
    check("the Deliver link opens the Approve step in Proposal", /\/engagement\/proposal\?step=approve/.test(page.url()), page.url().replace(O, ""));
    // A rejected trade leaves the working proposal, so its card is under All recommendations.
    await go("/recommendations");
    await click(page.getByTestId("rec-views").getByRole("button", { name: /^All/ }));
    await click(page.getByRole("button", { name: "Reopen" }).first());
    await page.waitForTimeout(800);
    await click(page.getByTestId("rec-views").getByRole("button", { name: /^Current draft/ }));
    const stillBlocked = (await page.getByTestId("trade-group-blocked").count()) ? squash(await page.getByTestId("trade-group-blocked").first().innerText()) : "";
    await shot("08f-reopened-not-in-draft");
    const afterReopen = await pendingOnDeliver();
    const n = (t) => Number((t.match(/^(\d+)/) ?? [])[1] ?? NaN);
    check("Reopen approves nothing and doesn't put the trade back in the proposal on its own", n(during) === n(before) - 1 && n(afterReopen) === n(during) && /isn.t in the working proposal/.test(stillBlocked), { before, during, afterReopen, stillBlocked });
    await go("/engagement/proposal/allocation");
    await click(page.locator('[id^="desk-action-"]').filter({ hasText: legName }).getByRole("checkbox", { name: "In draft" }).first());
    await go("/recommendations");
    if (await page.getByTestId("include-all-eligible").count()) { await click(page.getByTestId("include-all-eligible")); await click(page.getByTestId("include-all-confirm")); }
    const afterAdd = await pendingOnDeliver();
    await go("/recommendations");
    check("with the whole group back, it is no longer blocked and every trade waits for approval", (await page.getByTestId("trade-group-blocked").count()) === 0 && n(afterAdd) === n(before), { afterAdd });
  }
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
  await partB({ page, ctx, browser, token, files, click, fill, go, main, shot, status, bump, setPhase: (p) => { phase = p; } });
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
  check("the approved versions are unchanged after Stop sharing", /approved/i.test(after) && !/No version approved yet/.test(after) && /Version \d/.test(after), (after.match(/.{0,60}Version \d.{0,160}/) ?? [""])[0]);
  await status("11. sharing stopped");
  await shot("11-stopped");

  M.totalClicks = Object.values(M.clicks).reduce((a, b) => a + b, 0);
  M.failed = M.checks.filter((c) => !c.pass).length;
  fs.writeFileSync(path.join(OUT, `journey-${VARIANT}-${VP}.json`), JSON.stringify(M, null, 2));
  console.log(`${tag} clicks ${JSON.stringify(M.clicks)} total=${M.totalClicks} checks=${M.checks.length} failed=${M.failed} pageErrors=${M.errors.length}`);
  await browser.close();
}
main().catch((e) => { console.error(`${tag} CRASH in ${phase}:`, e.message.slice(0, 600)); fs.writeFileSync(path.join(OUT, `journey-${VARIANT}-${VP}.json`), JSON.stringify({ ...M, crash: { phase, message: e.message } }, null, 2)); process.exit(1); });
