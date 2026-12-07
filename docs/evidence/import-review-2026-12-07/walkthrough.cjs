// Import review walkthrough (7 December 2026). Fictional statement and household; isolated *.localhost origins.
// Usage: node walkthrough.cjs <statement.pdf> <outDir>   (server on :3977)
const { chromium } = require("playwright");
const fs = require("fs");
const path = require("path");

const [pdf, out] = process.argv.slice(2);
fs.mkdirSync(out, { recursive: true });
const results = [];
const check = (name, ok, detail) => {
  results.push(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `: ${JSON.stringify(detail)}` : ""}`);
};
const base = (n) => `http://${n}.localhost:3977`;
const bodyText = (page) => page.evaluate(() => document.body.innerText.replace(/\s+/g, " "));

async function openReview(page, origin) {
  await page.goto(base(origin) + "/import-center", { waitUntil: "networkidle" });
  await page.getByText("PDF statement", { exact: true }).click();
  await page.setInputFiles('input[type=file][accept*="pdf"]', pdf);
  await page.waitForSelector('[data-testid="import-review"]');
}
const row = (page, name) => page.locator("tr", { hasText: name }).first();

(async () => {
  const browser = await chromium.launch();

  // A. Review and correct before loading.
  {
    const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 }, deviceScaleFactor: 2 });
    const page = await ctx.newPage();
    page.on("dialog", (d) => d.accept());
    await openReview(page, "ir-a2");
    let t = await bodyText(page);
    check("before review: the account shows its recognized and stated totals and the difference", t.includes("recognized $535,000.00 · statement total $560,000.00 · difference $25,000.00"));
    check("before review: the unmatched row is shown as not imported, never as zero", t.includes("Value not read: not imported") && !/Harbor Point Income Fund[^$]*\$0\.00/.test(t));
    check("before review: two final-PDF blockers are listed", (await page.locator('[data-testid="open-blocker"]').count()) === 2, await page.locator('[data-testid="open-blocker"]').allInnerTexts());
    check("before review: the missing cost basis is listed with what it blocks", t.includes("Cost basis not recorded for Vanguard Total Stock Market ETF, iShares Core US Aggregate Bond ETF. This doesn't block the final PDF"));
    await page.screenshot({ path: path.join(out, "01-before-review.png"), fullPage: true });

    await row(page, "Harbor Point Income Fund").locator('[data-testid="row-source"] summary').click();
    t = await bodyText(page);
    check("trace: the unmatched row opens to its page and the statement's own text", t.includes("Harbor Point Income Fund HPIFX 2000 USD 12.50"));
    await row(page, "Harbor Point Income Fund").screenshot({ path: path.join(out, "02-trace-unmatched-row.png") });

    await page.locator('[data-testid="unmatched-value-input"]').fill("25,000.005");
    await page.getByRole("button", { name: "Use value" }).click();
    check("an entry with a fraction of a cent is refused with an explanation", (await page.locator('[data-testid="unmatched-row"] [role="alert"]').innerText()).includes("at most two decimal places"));
    await page.locator('[data-testid="unmatched-value-input"]').fill("25,000");
    await page.getByRole("button", { name: "Use value" }).click();
    await row(page, "Vanguard Total Stock Market ETF").locator('[data-testid="cost-basis-input"]').fill("281,250.50");
    await row(page, "Vanguard Total Stock Market ETF").getByRole("button", { name: "Save" }).click();
    await row(page, "iShares Core US Aggregate Bond ETF").locator('[data-testid="cost-basis-unknown"]').click();
    await row(page, "Harbor Point Income Fund").locator('[data-testid="cost-basis-unknown"]').click();
    t = await bodyText(page);
    check("after review: the rows account for the statement total", t.includes("recognized $560,000.00 · statement total $560,000.00 · accounted for") && t.includes("Matches the statement's total."));
    check("after review: entries are labelled as the advisor's", t.includes("$25,000.00 entered by you") && t.includes("$281,250.50 entered by you") && (t.match(/Unknown \(recorded by you\)/g) || []).length === 2);
    check("after review: no final-PDF blocker from the import remains; confirming values is still required", (await page.locator('[data-testid="open-blocker"]').count()) === 0 && t.includes("4 values will arrive not confirmed") && t.includes("The import accounts for the whole document."));
    await page.screenshot({ path: path.join(out, "03-after-review.png"), fullPage: true });

    await page.getByRole("button", { name: "Load as new client instead" }).click();
    await page.waitForURL(/accounts-assets/);
    await page.waitForLoadState("networkidle");
    await page.waitForFunction(() => document.body.innerText.includes("Import review by the advisor"), null, { timeout: 15000 }).catch(() => {});
    t = await bodyText(page);
    const banner = /rivera-statement\.pdf: the imported lines add up to the document's own totals \(\$560,000\.00\)\. Import review by the advisor \(\d{4}-\d{2}-\d{2}\): entered \$25,000\.00 for "Harbor Point Income Fund" \(page 1 of rivera-statement\.pdf\)/;
    check("loaded: Accounts & Assets shows the reconciled import and the advisor's review", banner.test(t));
    await page.getByText(/Import review by the advisor/).first().evaluate((el) => el.scrollIntoView({ block: "center" }));
    await page.screenshot({ path: path.join(out, "04-loaded-confirm-values.png"), fullPage: false });

    await page.reload({ waitUntil: "networkidle" });
    t = await bodyText(page);
    const saved = await page.evaluate(() => {
      const raw = Object.keys(localStorage).map((k) => localStorage.getItem(k)).find((v) => v && v.includes("rivera-statement.pdf"));
      const s = JSON.parse(raw).state;
      const fund = s.holdings.find((h) => h.assetName === "Harbor Point Income Fund");
      const vti = s.holdings.find((h) => h.assetName.startsWith("Vanguard"));
      const agg = s.holdings.find((h) => h.assetName.startsWith("iShares"));
      return { doc: s.sourceDocuments[0].importCompleteness, fund: [fund.nativeMarketValue, fund.valuationSource.kind, fund.sourceTrace.page], vti: vti.costBasis, agg: !!agg.costBasisUnknown };
    });
    check("after reload: the review survives (banner, entered value, cost basis answers, completeness)", banner.test(t) && saved.doc.status === "complete" && saved.fund[0] === 25000 && saved.fund[1] === "advisor_entered" && saved.vti === 281250.5 && saved.agg, saved);

    await page.goto(base("ir-a2") + "/pdf-preview", { waitUntil: "networkidle" });
    t = await bodyText(page);
    check("readiness: no import blocker for the reviewed statement", !t.includes("imported rows add up to") && !t.includes("couldn't be read and weren't imported"));
    await ctx.close();
  }

  // B. Left unresolved: the blockers reach readiness.
  {
    const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 }, deviceScaleFactor: 2 });
    const page = await ctx.newPage();
    page.on("dialog", (d) => d.accept());
    await openReview(page, "ir-b2");
    await page.getByRole("button", { name: "Load as new client instead" }).click();
    await page.waitForURL(/accounts-assets/);
    await page.goto(base("ir-b2") + "/pdf-preview", { waitUntil: "networkidle" });
    const t = await bodyText(page);
    check(
      "unresolved: readiness names both import blockers",
      t.includes("rivera-statement.pdf: imported rows add up to USD 535,000.00 but the document states USD 560,000.00") && t.includes("rivera-statement.pdf: 1 row couldn't be read and weren't imported")
    );
    const block = page.getByText("Imported documents fully accounted for").first();
    await block.scrollIntoViewIfNeeded();
    await page.screenshot({ path: path.join(out, "05-unresolved-readiness.png"), fullPage: false });
    await ctx.close();
  }

  // C. Phone width: the review fits with the table scrolling inside its card.
  {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    const page = await ctx.newPage();
    await openReview(page, "ir-c2");
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    check("phone: no horizontal page scroll", overflow <= 0, { overflow });
    await page.locator('[data-testid="import-review-open"]').scrollIntoViewIfNeeded();
    await page.screenshot({ path: path.join(out, "06-phone-still-open.png"), fullPage: false });
    await ctx.close();
  }

  await browser.close();
  const passed = results.filter((r) => r.startsWith("PASS")).length;
  results.push(`${passed}/${results.length} passed`);
  fs.writeFileSync(path.join(out, "results.txt"), results.join("\n") + "\n");
  console.log(results.join("\n"));
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
