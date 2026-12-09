// #139, the review of c692215: one order-independent rule for repeated account totals. Fresh contexts, fictional
// data only. Usage: [SHARE=url] node onb-round6.cjs <pdfDir> <outDir> <origin>
//  Refusals, each in both page orders, against the saved November statement (USD 2.00 sweep):
//   - USD and CAD account totals: Update disabled, naming CAD and USD; the review warns, naming both;
//   - a USD total and an unlabelled 3,454,137.00 over rows $2 short: Update disabled, naming the USD 2.00 difference;
//   - unlabelled totals over USD and CAD holdings: Update disabled, the currency can't be established.
//   After each Cancel the saved workspace is byte for byte unchanged; after a reload the sweep is still saved.
//  Controls: a USD and an unlabelled total in whole dollars leave Update available (both orders); the fully reconciled
//  statement with a USD and an unlabelled total updates (desktop: summary first; phone: rows first).
const { chromium, devices } = require("playwright");
const fs = require("node:fs");
const path = require("node:path");
const [PDFS, OUT, ORIGIN] = process.argv.slice(2);
const KEY = "atlas-proposal-engine";
const pdf = (n) => path.join(PDFS, n);
const results = [];
const check = (name, pass, detail = "") => {
  const d = typeof detail === "string" ? detail : JSON.stringify(detail);
  results.push(`${pass ? "PASS" : "FAIL"}  ${name}${d ? `: ${d}` : ""}`);
  console.log(results.at(-1));
};
const squash = (t) => String(t).replace(/\s+/g, " ").trim();

async function context(browser, phone) {
  const ctx = await browser.newContext({ ...(phone ? devices["iPhone 13"] : { viewport: { width: 1360, height: 900 }, deviceScaleFactor: 2 }), acceptDownloads: true });
  const page = await ctx.newPage();
  page.setDefaultTimeout(30000);
  page.on("dialog", (d) => d.dismiss());
  if (process.env.SHARE) await page.goto(process.env.SHARE, { waitUntil: "load" });
  return { ctx, page };
}
const saved = (page) => page.evaluate((k) => { const v = localStorage.getItem(k); return v ? JSON.parse(v).state : null; }, KEY);
const raw = (page) => page.evaluate((k) => localStorage.getItem(k), KEY);
const shot = (page, name, full = true) => page.screenshot({ path: path.join(OUT, `${name}.png`), fullPage: full });
const total = async (page) => squash(await page.getByTestId("household-total").innerText());

async function start(page) {
  await page.goto(`${ORIGIN}/`, { waitUntil: "networkidle" });
  await page.waitForFunction(() => document.querySelector('[data-testid="landing-actions"]')?.getAttribute("data-visitor") === "new");
  await page.getByTestId("upload-statements").click();
  await page.waitForURL((u) => u.pathname === "/onboarding");
  await page.getByTestId("household-name").fill("Okafor Household");
  await page.getByTestId("client-name").fill("Daniel & Priya Okafor (fictional)");
}
async function upload(page, file) {
  if (await page.getByTestId("add-another-statement").isVisible().catch(() => false)) {
    const [chooser] = await Promise.all([page.waitForEvent("filechooser"), page.getByTestId("add-another-statement").click()]);
    await chooser.setFiles(file);
  } else await page.getByTestId("statement-file").setInputFiles(file);
  await page.getByTestId("statement-review").waitFor();
}
async function add(page) {
  await page.getByTestId("commit-statement").click();
  await page.getByTestId("statement-added").waitFor();
}
async function reload(page) {
  await page.reload({ waitUntil: "networkidle" });
  await page.getByTestId("household-total").waitFor();
}
async function cancel(page) {
  await page.getByTestId("cancel-statement").click();
  await page.getByTestId("statement-next").waitFor();
}


const ORDERS = ["rows-first", "summary-first"];
const label = (o) => o.replace("-first", " page first");
const REFUSALS = [
  ["okafor-sweep-short-usd-cad", "USD and CAD totals", /Its account total is printed in different currencies \(CAD and USD\), so its rows can't be checked against it/,
    /The statement prints this account's total in different currencies \(CAD 3,454,137\.00 and USD 3,454,137\.00\), so it can't be checked against the holdings\./],
  ["okafor-sweep-short-usd-unlabelled", "a USD and an unlabelled 3,454,137.00 total, rows $2 short", /Its rows add up to USD 3,454,135\.00 but its statement total is USD 3,454,137\.00: a USD 2\.00 difference, and an update must match its statement total to the cent/, null],
  ["okafor-sweep-mixed-unlabelled", "unlabelled totals over USD and CAD holdings", /Its account total doesn't state a currency and its holdings are in several currencies \(CAD, USD\), so its rows can't be checked against it/,
    /The statement's account total doesn't state a currency and its holdings are in several currencies \(CAD, USD\), so it can't be checked against the holdings\./],
];

async function run(browser, phone) {
  const p = phone ? "phone-" : "";
  const tag = phone ? " (phone)" : "";
  const { ctx, page } = await context(browser, phone);
  await start(page);
  await upload(page, pdf("okafor-sweep-2026-11-30.pdf"));
  await add(page);
  const sweepOf = async () => (await saved(page)).holdings.find((h) => h.identifier?.value === "SWEEP");
  const s0 = await sweepOf();
  check(`setup${tag}: the USD 2.00 sweep is saved; $3,500,000.00`, s0?.nativeMarketValue === 2 && (await total(page)) === "$3,500,000.00", await total(page));
  const before = await raw(page);

  for (const [file, what, blockedRe, warnRe] of REFUSALS) {
    for (const order of ORDERS) {
      await upload(page, pdf(`${file}-${order}-2026-12-05.pdf`));
      const blocked = squash(await page.getByTestId("update-blocked").innerText());
      const review = squash(await page.getByTestId("statement-review").innerText());
      const badge = warnRe ? squash(await page.getByTestId("import-total-currency-problem").innerText()) : "";
      const badgeRe = file.includes("usd-cad") ? /The statement's account total can't be checked because its currency is printed as both CAD and USD/ : /The statement's account total can't be checked because its currency can't be established/;
      check(
        `${what}, ${label(order)}${tag}: Update is unavailable, with the reason${warnRe ? "; the review's badge and warning name the currency problem" : ""}`,
        blockedRe.test(blocked) && (await page.getByTestId("overlap-update").isDisabled()) && (!warnRe || (warnRe.test(review) && badgeRe.test(badge) && !/doesn't state totals/.test(review))),
        { blocked, ...(warnRe ? { badge, warned: warnRe.test(review) } : {}) }
      );
      if (order === "summary-first") await shot(page, `${p}61-${file.replace("okafor-sweep-", "")}-summary-first`);
      await cancel(page);
      check(`${what}, ${label(order)}${tag}: after Cancel the saved workspace is byte-for-byte unchanged`, (await raw(page)) === before);
    }
  }
  await reload(page);
  check(`after reload${tag}: the saved sweep is still there; $3,500,000.00`, JSON.stringify(await sweepOf()) === JSON.stringify(s0) && (await total(page)) === "$3,500,000.00", await total(page));

  for (const order of ORDERS) {
    await upload(page, pdf(`okafor-sweep-short-whole-dollars-unlabelled-${order}-2026-12-05.pdf`));
    check(`control, a USD and an unlabelled total in whole dollars, ${label(order)}${tag}: Update stays available`, (await page.getByTestId("update-blocked").count()) === 0 && (await page.getByTestId("overlap-update").isEnabled()));
    await cancel(page);
  }

  const order = phone ? "rows-first" : "summary-first";
  await upload(page, pdf(`okafor-sweep-full-usd-unlabelled-${order}-2026-12-05.pdf`));
  check(`control, the fully reconciled statement with a USD and an unlabelled total, ${label(order)}${tag}: Update is available`, (await page.getByTestId("update-blocked").count()) === 0 && (await page.getByTestId("overlap-update").isEnabled()));
  await page.getByTestId("overlap-update").check();
  await add(page);
  await reload(page);
  const s = await saved(page);
  check(
    `control, ${label(order)}${tag}: it updates the account, sweep included: $3,454,137.00 after reload`,
    s.accounts.length === 1 && s.holdings.length === 3 && (await sweepOf())?.nativeMarketValue === 2 && (await total(page)) === "$3,454,137.00",
    { accounts: s.accounts.length, holdings: s.holdings.length, total: await total(page) }
  );
  await shot(page, `${p}62-full-updated`);
  await ctx.close();
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();
  try {
    await run(browser, false);
    await run(browser, true);
  } catch (e) {
    check("script", false, String(e).split("\n")[0]);
  } finally {
    await browser.close();
  }
  const passed = results.filter((r) => r.startsWith("PASS")).length;
  fs.writeFileSync(path.join(OUT, "results-round6.txt"), [`Origin: ${ORIGIN}`, `${passed}/${results.length} passed`, ...results].join("\n") + "\n");
  console.log(`${passed}/${results.length} passed`);
  process.exit(passed === results.length ? 0 : 1);
})();
