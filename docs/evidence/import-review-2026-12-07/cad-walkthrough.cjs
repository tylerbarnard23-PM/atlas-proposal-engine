// The review of c2de17a: a USD 100 matched total plus an unreadable CAD row entered as CAD 25 stays unresolved.
// Fictional statement; isolated *.localhost origin. Usage: node cad-walkthrough.cjs <northwind-statement.pdf> <outDir> <origin>
const { chromium } = require("playwright");
const fs = require("fs");
const path = require("path");

const [pdf, out, origin = "cad"] = process.argv.slice(2);
fs.mkdirSync(out, { recursive: true });
const results = [];
const check = (name, ok, detail) => results.push(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `: ${JSON.stringify(detail)}` : ""}`);
const base = `http://${origin}.localhost:3977`;
const bodyText = (page) => page.evaluate(() => document.body.innerText.replace(/\s+/g, " "));
const BLOCKER = "northwind-statement.pdf: 1 entered value in CAD can't be added to the document's USD total, so the import can't be checked against it";

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  page.on("dialog", (d) => d.accept());
  await page.goto(base + "/import-center", { waitUntil: "networkidle" });
  await page.getByText("PDF statement", { exact: true }).click();
  await page.setInputFiles('input[type=file][accept*="pdf"]', pdf);
  await page.waitForSelector('[data-testid="import-review"]');
  let t = await bodyText(page);
  check("as read: the USD rows match the USD 100.00 total; the CAD row isn't imported", t.includes("Matches the statement's total.") && t.includes("Value not read: not imported"));

  await page.locator('[data-testid="unmatched-value-input"]').fill("25");
  await page.getByRole("button", { name: "Use value" }).click();
  t = await bodyText(page);
  check("entered CAD 25.00 is kept in CAD and labelled as the advisor's", t.includes("CAD 25.00 entered by you"));
  check("the subtotal is per currency, never USD and CAD added together", t.includes("recognized USD 100.00 + CAD 25.00") && !/125\.00/.test(t));
  check("the advisor sees why the total can't be verified", t.includes("The statement's total can't be verified.") && t.includes("Fictional Maple Bond Fund (CAD 25.00, as you entered it) is in another currency"));
  check("the account doesn't claim to be accounted for", t.includes("total can't be verified") && !t.includes("· accounted for"));
  check("Still open lists the final-PDF blocker", (await page.locator('[data-testid="open-blocker"]').allInnerTexts()).some((x) => x.includes(BLOCKER)));
  await page.screenshot({ path: path.join(out, "07-cad-entry-unverified.png"), fullPage: true });

  await page.getByRole("button", { name: "Load as new client instead" }).click();
  await page.waitForURL(/accounts-assets/);
  await page.waitForFunction(() => document.body.innerText.includes("northwind-statement.pdf:"), null, { timeout: 15000 }).catch(() => {});
  t = await bodyText(page);
  const banner = "northwind-statement.pdf: 1 entered value in CAD can't be added to the document's USD total, so the import can't be checked against it.";
  check("loaded: Accounts & Assets states the total can't be verified", t.includes(banner));
  await page.getByText(banner).first().evaluate((el) => el.scrollIntoView({ block: "center" }));
  await page.screenshot({ path: path.join(out, "08-cad-loaded.png") });

  await page.reload({ waitUntil: "networkidle" });
  await page.waitForFunction(() => document.body.innerText.includes("northwind-statement.pdf:"), null, { timeout: 15000 }).catch(() => {});
  t = await bodyText(page);
  const saved = await page.evaluate(() => {
    const raw = Object.keys(localStorage).map((k) => localStorage.getItem(k)).find((v) => v && v.includes("northwind-statement.pdf"));
    const s = JSON.parse(raw).state;
    const maple = s.holdings.find((h) => h.assetName === "Fictional Maple Bond Fund");
    return { c: s.sourceDocuments[0].importCompleteness, maple: [maple.nativeMarketValue, maple.currency] };
  });
  check("after reload: the blocker and the CAD value survive", t.includes(banner) && saved.c.reason === "total_unverified" && saved.maple[0] === 25 && saved.maple[1] === "CAD", saved);

  await page.goto(base + "/pdf-preview", { waitUntil: "networkidle" });
  t = await bodyText(page);
  check("PDF readiness names the blocker", t.includes(BLOCKER));
  await page.getByText("Imported documents fully accounted for").first().evaluate((el) => el.scrollIntoView({ block: "center" }));
  await page.screenshot({ path: path.join(out, "09-cad-readiness.png") });

  await browser.close();
  const passed = results.filter((r) => r.startsWith("PASS")).length;
  results.push(`${passed}/${results.length} passed`);
  fs.writeFileSync(path.join(out, "results-cad.txt"), results.join("\n") + "\n");
  console.log(results.join("\n"));
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
