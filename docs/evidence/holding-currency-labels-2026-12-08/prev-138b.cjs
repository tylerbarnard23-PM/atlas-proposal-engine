// #138 review on 00d3f0a: a manually entered CAD holding with no source document. Accounts & Assets → Add holding
// (CAD 40,000, fictional), its detail, then approve version 1 and issue the client PDF; the holdings appendix must say
// "Value in original currency", never "Statement amount". Fictional workspace reported in USD, CAD/USD 0.73.
// Usage: [SHARE=url] node prev-138b.cjs <workspace.json> <outDir> <origin>
const { chromium } = require("playwright");
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const [WS_FILE, OUT, ORIGIN] = process.argv.slice(2);
const KEY = "atlas-proposal-engine";
const NAME = "Fictional Lakeshore Private Note";
const results = [];
const check = (name, pass, detail = "") => { const d = typeof detail === "string" ? detail : JSON.stringify(detail); results.push(`${pass ? "PASS" : "FAIL"}  ${name}${d ? `: ${d}` : ""}`); console.log(results.at(-1)); };
const squash = (t) => String(t).replace(/\s+/g, " ").trim();
const pdfText = (file) => execFileSync("pdftotext", ["-layout", file, "-"], { encoding: "utf8" }).split("\f").map((p) => squash(p).replace(/ (?:[SAMPLE] )+/g, " "));
const RATE_DAY = new Date(Date.now() - 86400000).toISOString().slice(0, 10) + "T16:00:00Z";

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const w = JSON.parse(fs.readFileSync(WS_FILE, "utf8"));
  w.state.fxRates = [{ base: "CAD", quote: "USD", rate: 0.73, asOf: RATE_DAY, source: "ECB" }];
  // One approved action on an existing USD holding, so a version can be approved (the manual CAD holding isn't traded).
  const T = "2026-11-27T12:00:00Z";
  w.state.recommendations = [
    { id: "rec_trim", title: "Trim 10,000 from the equity fund", type: "reduce", currency: "USD", rationale: "Fictional rationale.", priority: "medium", status: "approved", includeInPdf: true, approvedByAdvisor: true, relatedHoldingId: "h_alloc_equity_fund", relatedAccountId: "acc_alloc_taxable", actionAmount: 10000, actionAmountUnit: "amount", clientBenefit: "Keeps equity at the model weight.", createdAt: T, updatedAt: T },
  ];
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 }, deviceScaleFactor: 2, acceptDownloads: true });
  await ctx.addInitScript(([k, ws]) => { if (!sessionStorage.getItem("seeded")) { localStorage.setItem(k, ws); sessionStorage.setItem("seeded", "1"); } }, [KEY, JSON.stringify(w)]);
  const page = await ctx.newPage();
  page.on("dialog", (d) => d.accept());
  page.setDefaultTimeout(30000);
  if (process.env.SHARE) await page.goto(process.env.SHARE, { waitUntil: "load" });
  await page.goto(`${ORIGIN}/accounts-assets`, { waitUntil: "networkidle" });

  // Add holding, as an advisor types it: CAD, 40,000, no statement.
  await page.getByRole("button", { name: "Add holding" }).first().click();
  const field = (label, tag = "input") => page.locator(`xpath=//label[normalize-space()='${label}']/following::${tag}[1]`);
  await field("Asset name *").fill(NAME);
  await field("Asset class", "select").selectOption("fixed_income");
  await field("Currency", "select").selectOption("CAD");
  await field("Market value").fill("40000");
  const preview = squash(await page.locator("text=Will save as").innerText());
  await page.screenshot({ path: path.join(OUT, "manual-add-form.png") });
  await page.getByRole("button", { name: "Add holding" }).last().click();
  await page.waitForFunction(([k, n]) => JSON.parse(localStorage.getItem(k)).state.holdings.some((h) => h.assetName === n), [KEY, NAME]);
  const saved = await page.evaluate(([k, n]) => { const s = JSON.parse(localStorage.getItem(k)).state; const h = s.holdings.find((x) => x.assetName === n); return { h, docs: s.sourceDocuments.length }; }, [KEY, NAME]);
  check("saved as entered: CAD 40,000, advisor_entered, no source document or trace", saved.h.currency === "CAD" && saved.h.nativeMarketValue === 40000 && saved.h.valuationSource.kind === "advisor_entered" && !saved.h.sourceTrace && saved.docs === 0, { currency: saved.h.currency, value: saved.h.nativeMarketValue, kind: saved.h.valuationSource.kind, docs: saved.docs });
  check("the form's preview names the currency (Will save as CAD 40,000.00)", preview.includes("CAD 40,000.00"), preview);

  // Its detail.
  await page.getByText(NAME).first().click();
  const drawer = page.locator("div.fixed.inset-0.z-50 > div").nth(1);
  await drawer.getByText("Holding Detail").waitFor();
  const detail = squash(await drawer.innerText());
  await drawer.screenshot({ path: path.join(OUT, "manual-detail.png") });
  check("detail: Value in original currency CAD 40,000.00; Reporting value (USD) $29,200.00 converted from CAD", /VALUE IN ORIGINAL CURRENCY CAD 40,000\.00 REPORTING VALUE \(USD\) \$29,200\.00 converted from CAD/i.test(detail), (detail.match(/Value in original currency.*?Cost basis/i) ?? [detail.slice(0, 300)])[0]);
  check("detail: no Approved value (none recorded) and no Statement amount wording", !/APPROVED VALUE/i.test(detail) && !/STATEMENT AMOUNT/i.test(detail));
  check("detail: the override names the currency it is entered in", /Advisor override \(value in original currency, CAD\)/i.test(detail));
  await page.locator("div.fixed.inset-0.z-50 > div").first().click({ position: { x: 20, y: 20 } });

  // Approve and issue.
  await page.goto(`${ORIGIN}/review`, { waitUntil: "networkidle" });
  await page.locator("#version-note").fill("Fictional approval note: manual CAD holding.");

  await page.getByRole("button", { name: /Approve version 1/ }).click();
  await page.waitForFunction((k) => JSON.parse(localStorage.getItem(k)).state.snapshots.length === 1, KEY);
  const v = await page.evaluate((k) => JSON.parse(localStorage.getItem(k)).state.snapshots[0], KEY);
  const [d] = await Promise.all([page.waitForEvent("download", { timeout: 120000 }), page.getByRole("button", { name: "Issue final PDF" }).click()]);
  const file = path.join(OUT, `manual-client-${d.suggestedFilename()}`);
  await d.saveAs(file);
  await browser.close();
  const pages = pdfText(file);
  const ai = pages.findIndex((p) => p.includes("Appendix — Holdings"));
  const a = pages[ai] ?? "";
  if (ai >= 0) execFileSync("pdftoppm", ["-png", "-r", "110", "-f", String(ai + 1), "-l", String(ai + 1), file, path.join(OUT, "manual-appendix")]);
  fs.writeFileSync(path.join(OUT, "manual-client.txt"), pages.join("\n\n----- page -----\n\n"));
  check("version freezes the marker original-approved-reporting-v1", v.inputs.holdingCurrencyLabels === "original-approved-reporting-v1", String(v.inputs.holdingCurrencyLabels));
  check("issued appendix headers: Value in original currency, Approved value, Reporting value (USD)", /VALUE IN ORIGINAL APPROVED REPORTING .*?CURRENCY VALUE VALUE \(USD\)/i.test(a) && !/STATEMENT AMOUNT|NATIVE VALUE/i.test(a), (a.match(/HOLDINGS.{0,160}/i) ?? [""])[0]);
  check("issued appendix row: CAD 40.0K — USD 29.2K converted from CAD", /Fictional Lakeshore.*?CAD 40\.0K — USD 29\.2K/.test(a) && /converted from CAD/.test(a), (a.match(/Fictional Lakeshore.{0,160}/) ?? [""])[0]);
  check("issued appendix legend: as on its statement, as entered or as corrected by the advisor", a.includes("as on its statement, as entered or as corrected by") && a.includes("Approved value: the value approved for this proposal"));
  check("issued PDF carries the version's fingerprint", pages.join(" ").includes(v.fingerprint), v.fingerprint);
  const passed = results.filter((x) => x.startsWith("PASS")).length;
  results.push(`${passed}/${results.length} checks passed (${ORIGIN})`);
  fs.writeFileSync(path.join(OUT, "results-manual.txt"), results.join("\n") + "\n");
  console.log(results.at(-1));
})().catch((e) => { console.error(e); process.exit(1); });
