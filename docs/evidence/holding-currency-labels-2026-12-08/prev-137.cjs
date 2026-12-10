// #137 before/after evidence. One fictional workspace reported in USD:
//   equity fund:  USD 350,000
//   bond fund:    statement CAD 170,000, value approved at EUR 100,000 (EUR/USD 1.0800 -> USD 108,000; CAD/USD 0.73 stored)
//   Maple fund:   CAD 25 (the #137 repro: an entered CAD value), awaiting confirmation
//   cash:         USD 25,000
// Steps: Accounts & Assets (Confirm holding values row, the bond's detail), confirm Maple, approve version 1 in Review
// & present, issue the client PDF, read its holdings appendix. With PRIOR=<dir of a "before" run>, the version approved
// there (on the earlier code) is reprinted here and compared with the PDF it issued then.
// Usage: [PRIOR=dir] [SHARE=url] node prev-137.cjs <workspace.json> <outDir> <origin> <before|after>
const { chromium } = require("playwright");
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const [WS_FILE, OUT, ORIGIN, LABEL] = process.argv.slice(2);
const KEY = "atlas-proposal-engine";
const T = "2026-11-27T12:00:00Z";
const ACC = "acc_alloc_taxable", EQUITY = "h_alloc_equity_fund", BONDS = "h_alloc_core_bond_fund", MAPLE = "h_maple_bond_fund";
const RATE_DAY = new Date(Date.now() - 86400000).toISOString().slice(0, 10) + "T16:00:00Z";
const results = [];
const after = LABEL === "after";
const check = (name, pass, detail = "") => { const d = typeof detail === "string" ? detail : JSON.stringify(detail); results.push(`${pass ? "PASS" : "FAIL"}  ${name}${d ? `: ${d}` : ""}`); console.log(results.at(-1)); };
const note = (name, detail) => { results.push(`OBSERVED  ${name}: ${detail}`); console.log(results.at(-1)); };
const squash = (t) => String(t).replace(/\s+/g, " ").trim();
const pdfText = (file) => execFileSync("pdftotext", ["-layout", file, "-"], { encoding: "utf8" }).split("\f").map((p) => squash(p).replace(/ (?:[SAMPLE] )+/g, " "));
const norm = (pages) => pages.map((p) => p.replace(/\d{1,2}:\d{2} [AP]M/g, "TIME"));
const approvedIn = (amount, currency) => ({ amount, currency, source: { kind: "statement", asOf: "2026-10-31", confidence: "high" }, lockedAt: T, lockedBy: "Fictional Approver" });

function seed() {
  const w = JSON.parse(fs.readFileSync(WS_FILE, "utf8"));
  const eq = w.state.holdings.find((h) => h.id === EQUITY);
  const bd = w.state.holdings.find((h) => h.id === BONDS);
  w.state.holdings = [
    eq,
    { ...bd, currency: "CAD", nativeMarketValue: 170000, proposalApprovedValue: approvedIn(100000, "EUR") },
    { ...bd, id: MAPLE, assetName: "Fictional Maple Bond Fund", currency: "CAD", nativeMarketValue: 25, quantity: undefined, price: undefined, advisorVerification: "unverified", valuationSource: { kind: "advisor_override", asOf: "2026-10-31", confidence: "high", note: "Entered from the fictional Northwind statement" } },
    w.state.holdings.find((h) => h.id === "h_alloc_cash"),
  ];
  w.state.fxRates = [
    { base: "EUR", quote: "USD", rate: 1.08, asOf: RATE_DAY, source: "ECB" },
    { base: "CAD", quote: "USD", rate: 0.73, asOf: RATE_DAY, source: "ECB" },
  ];
  w.state.recommendations = [
    { id: "rec_trim", title: "Trim 10,000 from the equity fund", type: "reduce", currency: "USD", rationale: "Fictional rationale.", priority: "medium", status: "approved", includeInPdf: true, approvedByAdvisor: true, relatedHoldingId: EQUITY, relatedAccountId: ACC, actionAmount: 10000, actionAmountUnit: "amount", clientBenefit: "Keeps equity at the model weight.", createdAt: T, updatedAt: T },
  ];
  return w;
}
async function dl(page, button, file) {
  const [d] = await Promise.all([page.waitForEvent("download", { timeout: 120000 }), button.click()]);
  const out = path.join(OUT, `${file}-${d.suggestedFilename()}`);
  await d.saveAs(out);
  return out;
}
async function context(browser, workspace) {
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 }, deviceScaleFactor: 2, acceptDownloads: true });
  await ctx.addInitScript(([k, ws]) => { if (!sessionStorage.getItem("seeded")) { localStorage.setItem(k, ws); sessionStorage.setItem("seeded", "1"); } }, [KEY, JSON.stringify(workspace)]);
  const page = await ctx.newPage();
  page.on("dialog", (d) => d.accept());
  page.setDefaultTimeout(30000);
  if (process.env.SHARE) await page.goto(process.env.SHARE, { waitUntil: "load" });
  return { ctx, page };
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();
  const { ctx, page } = await context(browser, seed());

  // Accounts & Assets: the review list.
  await page.goto(`${ORIGIN}/accounts-assets?review=1`, { waitUntil: "networkidle" });
  const row = (name) => page.locator("div.grid", { hasText: name }).last();
  await row("Fictional Maple Bond Fund").scrollIntoViewIfNeeded();
  const maple = squash(await row("Fictional Maple Bond Fund").innerText());
  const bond = squash(await row("Fictional Core Bond Fund").innerText());
  const equity = squash(await row("Fictional Equity Fund").innerText());
  await row("Fictional Maple Bond Fund").screenshot({ path: path.join(OUT, `${LABEL}-row-maple.png`) });
  await row("Fictional Core Bond Fund").screenshot({ path: path.join(OUT, `${LABEL}-row-bond.png`) });
  await page.screenshot({ path: path.join(OUT, `${LABEL}-confirm-values.png`) });
  note("Maple row", maple);
  note("Bond row", bond);
  note("Equity row", equity);
  // The bond's detail.
  await row("Fictional Core Bond Fund").getByRole("button", { name: "Details" }).click();
  const drawer = page.locator("div.fixed.inset-0.z-50 > div").nth(1);
  await drawer.getByText("Holding Detail").waitFor();
  const detail = squash(await drawer.innerText());
  await drawer.screenshot({ path: path.join(OUT, `${LABEL}-detail-bond.png`) });
  note("Bond detail", (detail.match(/Quantity.*?Valuation date/) ?? [detail.slice(0, 400)])[0]);
  await page.locator("div.fixed.inset-0.z-50 > div").first().click({ position: { x: 20, y: 20 } });
  await page.waitForTimeout(300);
  if (after) {
    check("Maple row: the CAD value reads CAD 25.00, never a bare $25.00", maple.includes("CAD 25.00") && !/(^|[^A-Z ])\$25\.00/.test(maple.replace(/CAD 25\.00/g, "")), maple);
    check("Maple row: its converted value is labelled ($18.25 converted from CAD)", maple.includes("$18.25 converted from CAD"), maple);
    check("Bond row: statement CAD 170,000.00, approved EUR 100,000.00, $108,000.00 converted from EUR", bond.includes("CAD 170,000.00") && bond.includes("Approved EUR 100,000.00") && bond.includes("$108,000.00 converted from EUR"), bond);
    check("Equity row (USD in a USD report): $350,000.00, no conversion line", equity.includes("$350,000.00") && !equity.includes("converted"), equity);
    check("Bond detail: statement amount, approved value and reporting value with their currencies", /STATEMENT AMOUNT CAD 170,000\.00 APPROVED VALUE EUR 100,000\.00 REPORTING VALUE \(USD\) \$108,000\.00 converted from EUR/i.test(detail), (detail.match(/Statement amount.*?Cost basis/i) ?? [""])[0]);
  }

  // Confirm Maple in the list, then approve and issue.
  await page.getByRole("button", { name: "Confirm Fictional Maple Bond Fund" }).click();
  await page.waitForFunction(([k, id]) => JSON.parse(localStorage.getItem(k)).state.holdings.find((h) => h.id === id).advisorVerification !== "unverified", [KEY, MAPLE]);
  await page.goto(`${ORIGIN}/review`, { waitUntil: "networkidle" });
  await page.locator("#version-note").fill("Fictional approval note: #137 currency labels.");
  await page.getByRole("button", { name: /Approve version 1/ }).click();
  await page.waitForFunction((k) => JSON.parse(localStorage.getItem(k)).state.snapshots.length === 1, KEY);
  const v = await page.evaluate((k) => JSON.parse(localStorage.getItem(k)).state.snapshots[0], KEY);
  const client = await dl(page, page.getByRole("button", { name: "Issue final PDF" }), `${LABEL}-client`);
  fs.writeFileSync(path.join(OUT, `${LABEL}-workspace.json`), await page.evaluate((k) => localStorage.getItem(k), KEY));
  await ctx.close();

  const pages = pdfText(client);
  fs.writeFileSync(path.join(OUT, `${LABEL}-client.txt`), pages.join("\n\n----- page -----\n\n"));
  const ai = pages.findIndex((p) => p.includes("Appendix — Holdings"));
  const appendix = pages[ai] ?? "";
  if (ai >= 0) execFileSync("pdftoppm", ["-png", "-r", "110", "-f", String(ai + 1), "-l", String(ai + 1), client, path.join(OUT, `${LABEL}-appendix`)]);
  note("version marker", String(v.inputs.holdingCurrencyLabels));
  note("appendix", (appendix.match(/HOLDING.*?(?=Stratovell|SAMPLE generated|$)/i) ?? [appendix.slice(0, 600)])[0]);
  check("client PDF carries the version's fingerprint", pages.join(" ").includes(v.fingerprint), v.fingerprint);
  if (after) {
    check("new version freezes the marker", v.inputs.holdingCurrencyLabels === "statement-approved-reporting-v1");
    check("appendix headers: Statement amount, Approved value, Reporting value (USD)", /STATEMENT APPROVED REPORTING VALUE HOLDING ACCOUNT ASSET CLASS AMOUNT VALUE \(USD\)/i.test(appendix) && !/NATIVE VALUE/i.test(appendix), (appendix.match(/HOLDING.{0,120}/i) ?? [""])[0]);
    check("appendix bond row: CAD 170.0K | EUR 100.0K | USD 108.0K converted from EUR", /Fictional Core Bond (?:Fund )?Fictional Taxable (?:Account )?Fixed Income CAD 170\.0K EUR 100\.0K USD 108\.0K (?:Fund Account )?converted from EUR/.test(appendix), (appendix.match(/Fictional Core Bond.{0,160}/) ?? [""])[0]);
    check("appendix Maple row: CAD 25.0 | — | USD 18.25 converted from CAD", /Fictional Maple (?:Bond Fund )?Fictional Taxable (?:Account )?Fixed Income CAD 25\.0 — USD 18\.25 (?:Bond Fund Account )?converted from CAD/.test(appendix), (appendix.match(/Fictional Maple.{0,160}/) ?? [""])[0]);
    check("appendix legend says which amount is used", appendix.includes("where there is one, it is the value used"));
  }

  // A version approved on the earlier code, reprinted here.
  if (process.env.PRIOR) {
    const prior = JSON.parse(fs.readFileSync(path.join(process.env.PRIOR, "before-workspace.json"), "utf8"));
    const priorPdf = fs.readdirSync(process.env.PRIOR).find((f) => f.startsWith("before-client-") && f.endsWith(".pdf"));
    const p0 = pdfText(path.join(process.env.PRIOR, priorPdf));
    const { ctx: c2, page: p2 } = await context(browser, prior);
    await p2.goto(`${ORIGIN}/review`, { waitUntil: "networkidle" });
    const reprint = await dl(p2, p2.getByRole("button", { name: "Issue final PDF" }), "reprint-pre-release");
    await c2.close();
    const p1 = pdfText(reprint);
    fs.writeFileSync(path.join(OUT, "reprint-pre-release.txt"), p1.join("\n\n----- page -----\n\n"));
    const n0 = norm(p0), n1 = norm(p1);
    const diff = n0.map((p, i) => (p === n1[i] ? null : i + 1)).filter(Boolean);
    const fp = prior.state.snapshots[0].fingerprint;
    check("pre-release version: no marker", prior.state.snapshots[0].inputs.holdingCurrencyLabels === undefined);
    check("pre-release version reprints with the same client text, page for page (clock times aside)", n0.length === n1.length && diff.length === 0, { pages: [n0.length, n1.length], differingPages: diff });
    check("pre-release version reprints with the same fingerprint", p0.join(" ").includes(fp) && p1.join(" ").includes(fp), fp);
    const a1 = p1.find((p) => p.includes("Appendix — Holdings")) ?? "";
    check("pre-release appendix keeps its approved columns (Currency, Native value)", /CURRENCY NATIVE VALUE USD/i.test(a1) && !/STATEMENT AMOUNT/i.test(a1), (a1.match(/HOLDING.{0,100}/i) ?? [""])[0]);
  }
  await browser.close();
  const passed = results.filter((x) => x.startsWith("PASS")).length;
  const total = results.filter((x) => /^(PASS|FAIL)/.test(x)).length;
  results.push(`${passed}/${total} checks passed (${LABEL}, ${ORIGIN})`);
  fs.writeFileSync(path.join(OUT, `results-${LABEL}.txt`), results.join("\n") + "\n");
  console.log(results.at(-1));
})().catch((e) => { console.error(e); process.exit(1); });
