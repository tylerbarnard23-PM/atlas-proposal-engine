// Recommendation builder (7 December 2026): missing tax facts beside each action that sells a holding.
// Fictional one-account workspace (tests/support/allocationFixture.ts, "growth" brief): USD 500,000 in a taxable-by-name
// brokerage account with no tax treatment and no cost basis recorded. Isolated *.localhost origin; in-memory browser
// profile; no AI, connector or network call.
// Usage: node walkthrough.cjs <outDir> <workspace.json> [port]
const { chromium } = require("playwright");
const fs = require("node:fs");
const path = require("node:path");
const [OUT, WS_FILE, PORT = "3980"] = process.argv.slice(2);
const WORKSPACE = fs.readFileSync(WS_FILE, "utf8");
const KEY = "atlas-proposal-engine";
const EQUITY = "h_alloc_equity_fund";
const BONDS = "h_alloc_core_bond_fund";
const results = [];
const check = (name, pass, detail = "") => {
  const d = typeof detail === "string" ? detail : JSON.stringify(detail);
  results.push({ name, pass: !!pass, detail: d });
  console.log(`${pass ? "PASS" : "FAIL"}  ${name}${d ? `: ${d}` : ""}`);
};
const squash = (t) => String(t).replace(/\s+/g, " ").trim();
const drawer = (page) => page.locator("div.fixed.inset-0.z-50");
const MISSING = "Tax facts this sale turns on: Fictional Taxable Account's tax treatment isn't recorded. Fictional Equity Fund's cost basis isn't recorded. Record in Accounts & Assets";

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 }, deviceScaleFactor: 2 });
  await ctx.addInitScript(([k, ws]) => {
    if (!sessionStorage.getItem("seeded")) {
      localStorage.setItem(k, ws);
      sessionStorage.setItem("seeded", "1");
    }
  }, [KEY, WORKSPACE]);
  const page = await ctx.newPage();
  page.setDefaultTimeout(30_000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  const origin = `http://rb-tax.localhost:${PORT}`;
  await page.goto(`${origin}/recommendations`, { waitUntil: "networkidle" });

  // 1. A purchase: nothing to say about tax facts.
  await page.getByRole("button", { name: "New recommendation" }).click();
  const d = drawer(page);
  await d.locator("input").first().fill("Add to the core bond fund");
  await d.locator("select").filter({ has: page.locator('option[value="increase"]') }).first().selectOption("increase");
  await d.locator("select").filter({ has: page.locator(`option[value="${BONDS}"]`) }).first().selectOption(BONDS);
  await d.getByLabel("Action amount", { exact: true }).fill("20000");
  await page.waitForTimeout(300);
  check("a purchase shows no tax facts", (await page.getByTestId("preview-tax-facts").count()) === 0);

  // 2. The same draft turned into a sale of the equity fund: both missing facts, before approval.
  await d.locator("input").first().fill("Trim the equity fund");
  await d.locator("select").filter({ has: page.locator('option[value="reduce"]') }).first().selectOption("reduce");
  await d.locator("select").filter({ has: page.locator(`option[value="${EQUITY}"]`) }).first().selectOption(EQUITY);
  await d.getByLabel("Action amount", { exact: true }).fill("30000");
  await page.waitForTimeout(300);
  const editor = squash(await page.getByTestId("preview-tax-facts").innerText());
  check("a sale: the editor shows both missing facts beside the figures, before approval", editor === MISSING, editor);
  check("the note links to Accounts & Assets", (await page.getByTestId("preview-tax-facts").getByRole("link", { name: "Record in Accounts & Assets" }).getAttribute("href")) === "/accounts-assets");
  await page.getByTestId("preview-tax-facts").scrollIntoViewIfNeeded();
  await page.screenshot({ path: path.join(OUT, "01-sale-editor-tax-facts.png") });
  await d.getByRole("button", { name: "Save" }).click();
  await page.waitForTimeout(500);
  const card = squash(await page.getByTestId("rec-card-tax-facts").innerText());
  check("the saved card says the same", card === MISSING, card);
  await page.getByTestId("rec-card-tax-facts").scrollIntoViewIfNeeded();
  await page.screenshot({ path: path.join(OUT, "02-sale-card-tax-facts.png") });

  // 3. Recorded on Accounts & Assets as Taxable: only the cost basis is left.
  await page.goto(`${origin}/accounts-assets`, { waitUntil: "networkidle" });
  await page.getByLabel("Tax treatment of Fictional Taxable Account").selectOption("taxable");
  await page.waitForTimeout(300);
  await page.goto(`${origin}/recommendations`, { waitUntil: "networkidle" });
  const afterTaxable = squash(await page.getByTestId("rec-card-tax-facts").innerText());
  check("recorded as Taxable: only the cost basis is left", afterTaxable === "Tax facts this sale turns on: Fictional Equity Fund's cost basis isn't recorded. Record in Accounts & Assets", afterTaxable);

  // 4. Recorded as Tax-deferred instead: a sale inside it realizes no taxable gain, so nothing is left.
  await page.goto(`${origin}/accounts-assets`, { waitUntil: "networkidle" });
  await page.getByLabel("Tax treatment of Fictional Taxable Account").selectOption("tax_deferred");
  await page.waitForTimeout(300);
  await page.goto(`${origin}/recommendations`, { waitUntil: "networkidle" });
  check("recorded as Tax-deferred: no tax facts are listed", (await page.getByTestId("rec-card-tax-facts").count()) === 0);
  await page.screenshot({ path: path.join(OUT, "03-tax-deferred-no-facts.png") });
  check("no page errors", errors.length === 0, errors.slice(0, 2));

  await browser.close();
  const passed = results.filter((r) => r.pass).length;
  fs.writeFileSync(path.join(OUT, "results.json"), JSON.stringify(results, null, 2));
  console.log(`${passed}/${results.length} passed`);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
