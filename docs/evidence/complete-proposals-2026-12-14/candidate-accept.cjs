// PR 6c-2: the advisor reviews Claude's new candidates on Proposal › Review and compare, desktop and iPhone 13.
// Fictional workspace only (candidate-workspace.json: the cash-and-caution household from tests/support/allocationFixture.ts
// with one decision buying two new candidates: ZZQT, resolved from the recorded synthetic responses, and a described
// Treasury fund). Isolated *.localhost origin; no Claude call.
// Usage: node candidate-accept.cjs <outDir> <origin>
//   e.g. node docs/evidence/complete-proposals-2026-12-14/candidate-accept.cjs ./out http://candidates.localhost:3219
const { chromium, devices } = require("playwright");
const fs = require("node:fs");
const path = require("node:path");
const [OUT, ORIGIN] = process.argv.slice(2);
const BACKUP = path.join(__dirname, "candidate-workspace.json");
const results = [];
const check = (name, pass, detail = "") => {
  const d = typeof detail === "string" ? detail : JSON.stringify(detail);
  results.push(`${pass ? "PASS" : "FAIL"}  ${name}${d ? `: ${d}` : ""}`);
  console.log(results.at(-1));
};
const squash = (t) => String(t).replace(/\s+/g, " ").trim();
const daysAgo = (n) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);

async function run(browser, phone) {
  const tag = phone ? " (phone)" : "";
  const shot = (name) => path.join(OUT, `${phone ? "phone" : "desktop"}-${name}.png`);
  // On a phone the next step is a bar fixed to the bottom of the screen, so the shot is of the screen with the panel at its top.
  const snap = async (el, name) => {
    if (!phone) return el.screenshot({ path: shot(name) });
    await el.evaluate((e) => e.scrollIntoView({ block: "start" }));
    await page.evaluate(() => window.scrollBy(0, -70));
    await page.waitForTimeout(200);
    return page.screenshot({ path: shot(name) });
  };
  const ctx = await browser.newContext({ ...(phone ? devices["iPhone 13"] : { viewport: { width: 1360, height: 900 }, deviceScaleFactor: 2 }) });
  const page = await ctx.newPage();
  page.setDefaultTimeout(30000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e).split("\n")[0]));
  page.on("dialog", (d) => d.accept());
  await page.goto(`${ORIGIN}/clients`, { waitUntil: "networkidle" });
  await page.getByTestId("clients-restore-file").setInputFiles(BACKUP);
  await page.getByTestId("restore-confirm").click();
  await page.waitForURL((u) => u.pathname === "/dashboard");
  await page.goto(`${ORIGIN}/engagement/proposal?step=review`, { waitUntil: "networkidle" });

  const panels = page.getByTestId("candidate-review");
  await panels.first().waitFor();
  const zzqt = panels.filter({ hasText: "QUARTZLINE" });
  const fund = panels.filter({ hasText: "short-duration US Treasury fund" });
  check(`review${tag}: each new candidate has its own review panel`, (await panels.count()) === 2 && (await zzqt.count()) === 1 && (await fund.count()) === 1, `${await panels.count()} panels`);

  const z = squash(await zzqt.innerText());
  check(`review${tag}: what Claude proposed is shown apart from the public record, SEC SIC never called GICS`, /What Claude proposed/.test(z) && /Ticker ZZQT/.test(z) && /Claude suggested Equity: a suggestion, not a classification/.test(z) && /What the public record shows/.test(z) && /QUARTZLINE INSTRUMENTS INC/.test(z) && /SEC SIC 3571/.test(z) && /not GICS/.test(z) && /OpenFIGI \(identifiers only\), retrieved/.test(z) && /Stratovell supplies no price/.test(z), z.slice(0, 500));
  const blank = await zzqt.locator("select, input:not([type=checkbox]):not([type=radio])").evaluateAll((els) => els.map((e) => e.value));
  const ticked = await zzqt.locator("input[type=checkbox], input[type=radio]").evaluateAll((els) => els.filter((e) => e.checked).length);
  check(`review${tag}: the form starts empty, nothing prefilled from Claude's suggestion`, blank.length >= 6 && blank.every((v) => v === "") && ticked === 0, { blank, ticked });
  const f = squash(await fund.innerText());
  check(`review${tag}: a described candidate asks for its identifier and only the advisor's own classification`, (await fund.getByTestId("candidate-identifier-value").count()) === 1 && (await fund.getByRole("radio", { name: /SEC EDGAR/ }).count()) === 0 && /SEC EDGAR didn't identify this candidate/.test(f), f.slice(0, 300));

  const approveDisabled = async () => (await page.getByRole("button", { name: /^Approve$/ }).evaluateAll((els) => els.map((e) => e.disabled)));
  const before = await approveDisabled();
  check(`review${tag}: unreviewed, every record of the decision stays unapprovable`, before.length >= 4 && before.every(Boolean), before);

  await zzqt.scrollIntoViewIfNeeded();
  await page.waitForTimeout(200);
  await snap(zzqt, "candidate-review");

  await zzqt.getByTestId("candidate-review-record").click();
  const err = squash(await zzqt.getByTestId("candidate-review-error").innerText());
  check(`review${tag}: an empty review is refused with what to do`, /Confirm that this is the security you intend to propose/.test(err), err);

  await zzqt.getByTestId("candidate-confirm").check();
  await zzqt.getByLabel("Price", { exact: true }).fill("41.25");
  await zzqt.getByLabel("Currency", { exact: true }).selectOption("USD");
  await zzqt.getByLabel("As of", { exact: true }).fill(daysAgo(2));
  await zzqt.getByLabel("Where the price comes from", { exact: true }).fill("Custodian quote (fictional)");
  await zzqt.getByRole("radio", { name: /SEC EDGAR: its industry is SEC SIC 3571/ }).check();
  check(`review${tag}: with SEC EDGAR as the source, SEC's SIC is used and no code is asked for`, (await zzqt.getByTestId("candidate-sic-code").count()) === 0);
  await zzqt.getByLabel("Asset class", { exact: true }).selectOption("equity");
  await zzqt.getByLabel("Security type", { exact: true }).selectOption("stock");
  await zzqt.getByTestId("candidate-review-record").click();
  await zzqt.getByTestId("candidate-reviewed").waitFor();
  const rz = squash(await zzqt.getByTestId("candidate-reviewed").innerText());
  check(`review${tag}: the recorded review shows identification, valuation input and classification with its source`, /Confirmed .*Ticker ZZQT/.test(rz) && /41\.25 USD as of/.test(rz) && /Custodian quote \(fictional\)/.test(rz) && /Equity, Stock\. Industry SEC SIC 3571 .* from SEC EDGAR \(not GICS\)/.test(rz), rz);
  const still = await approveDisabled();
  check(`review${tag}: with one candidate still unreviewed, the decision stays unapprovable`, still.every(Boolean), still);

  // The exploratory note on the decision links straight to the other candidate's panel and focuses its first control.
  const link = page.getByTestId("rec-candidate-review-link").first();
  await link.click();
  await page.waitForTimeout(800);
  const focused = await page.evaluate(() => {
    const a = document.activeElement;
    return { testid: a?.getAttribute("data-testid"), inFund: !!a?.closest("[data-testid=candidate-review]")?.textContent?.includes("short-duration US Treasury fund") };
  });
  check(`review${tag}: "Review it" in the exploratory note opens the other candidate's panel at its first control`, focused.testid === "candidate-confirm" && focused.inFund, focused);

  await fund.getByLabel("Identifier type", { exact: true }).selectOption("ticker");
  await fund.getByTestId("candidate-identifier-value").fill("zzst");
  await fund.getByTestId("candidate-confirm").check();
  await fund.getByLabel("Price", { exact: true }).fill("100.02");
  await fund.getByLabel("Currency", { exact: true }).selectOption("USD");
  await fund.getByLabel("As of", { exact: true }).fill(daysAgo(1));
  await fund.getByLabel("Where the price comes from", { exact: true }).fill("Prospectus NAV (fictional)");
  await fund.getByRole("radio", { name: "My own classification" }).check();
  // The client's reviewed restriction on an SEC SIC industry needs the fund's SIC code; the advisor enters it as their own.
  check(`review${tag}: the client's SIC restriction asks the advisor for the described candidate's SIC code`, (await fund.getByTestId("candidate-sic-code").count()) === 1);
  await fund.getByTestId("candidate-sic-code").fill("6189");
  await fund.getByLabel("Asset class", { exact: true }).selectOption("fixed_income");
  await fund.getByLabel("Security type", { exact: true }).selectOption("etf");
  await fund.getByTestId("candidate-review-record").click();
  await fund.getByTestId("candidate-reviewed").waitFor();
  const rf = squash(await fund.getByTestId("candidate-reviewed").innerText());
  check(`review${tag}: a described candidate is recorded with the advisor's identifier and own classification`, /Ticker ZZST/.test(rf) && /Fixed Income, ETF\. Your classification, industry SEC SIC 6189 \(your entry\)/.test(rf), rf);

  await page.waitForTimeout(300);
  const notes = await page.getByTestId("rec-exploratory").count();
  const bulk = page.getByRole("button", { name: /Approve all eligible/ });
  const bulkText = squash(await bulk.first().innerText());
  check(`review${tag}: both reviewed, the decision is executable and bulk approval counts it`, notes === 0 && /\((5|[1-9]\d*)\)/.test(bulkText) && !(await bulk.first().isDisabled()), { notes, bulkText });
  await bulk.first().click();
  await page.waitForTimeout(500);
  const approved = squash(await page.getByTestId("approved-count").innerText());
  check(`review${tag}: Approve all eligible approves the decision`, Number(approved) >= 5, approved);

  // Changing an approved candidate's review says it returns to review, and it does.
  await zzqt.getByTestId("candidate-review-change").click();
  const warn = squash(await zzqt.innerText());
  await zzqt.getByLabel("Price", { exact: true }).fill("41.30");
  await zzqt.getByTestId("candidate-review-record").click();
  await zzqt.getByTestId("candidate-reviewed").waitFor();
  const card = page.locator("[id^=rec-]").filter({ has: zzqt });
  const badges = squash(await card.first().innerText()).slice(0, 200);
  check(`review${tag}: changing an approved candidate's review warns, then returns it to review`, /changing its review returns it to review/.test(warn) && /not approved/i.test(badges) && /41\.3 USD/.test(squash(await zzqt.innerText())), { warn: /changing its review returns it to review/.test(warn), badges, after: squash(await zzqt.getByTestId("candidate-reviewed").innerText()).slice(0, 200) });

  await fund.scrollIntoViewIfNeeded();
  await page.waitForTimeout(200);
  await snap(fund, "candidate-reviewed");
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check(`review${tag}: no horizontal overflow; no page errors`, over <= 0 && errors.length === 0, errors.slice(0, 2).join(" | ") || `overflow ${over}`);
  await ctx.close();
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();
  try {
    await run(browser, false);
    await run(browser, true);
  } finally {
    await browser.close();
  }
  fs.writeFileSync(path.join(OUT, "candidate-results.txt"), results.join("\n") + "\n");
  const failed = results.filter((r) => r.startsWith("FAIL")).length;
  console.log(`${results.length - failed} of ${results.length} passed`);
  process.exit(failed ? 1 : 0);
})();
