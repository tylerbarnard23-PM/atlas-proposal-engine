// #139, the review of ed50b74: a total printed twice (whole dollars and cents), in both page orders. Fresh contexts,
// fictional data only. Usage: [SHARE=url] node onb-round5.cjs <pdfDir> <outDir> <origin>
//  - the $2-short sweep statement with its total printed twice blocks Update in both page orders, naming the USD 2.00
//    difference; Cancel leaves the saved workspace byte for byte; the saved sweep survives a reload;
//  - controls: whole dollars in both occurrences leave Update available in both orders; the fully reconciled
//    statement with its total printed twice updates (desktop: summary page first; phone: rows page first).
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


const ORDERS = [["rows-first", "rows page first (whole dollars first, cents last)"], ["summary-first", "summary page first (cents first, whole dollars last)"]];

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

  for (const [order, label] of ORDERS) {
    await upload(page, pdf(`okafor-sweep-short-total-twice-${order}-2026-12-05.pdf`));
    const acct = squash(await page.getByTestId("import-review-account").first().innerText());
    const blocked = squash(await page.getByTestId("update-blocked").innerText());
    check(
      `total twice, rows $2 short, ${label}${tag}: the review shows the $2.00 difference and Update is unavailable, naming it`,
      /statement total \$3,454,137\.00 · accounted for within rounding \(difference \$2\.00\)/.test(acct) &&
        /Its rows add up to USD 3,454,135\.00 but its statement total is USD 3,454,137\.00: a USD 2\.00 difference, and an update must match its statement total to the cent/.test(blocked) &&
        (await page.getByTestId("overlap-update").isDisabled()),
      { acct, blocked }
    );
    await shot(page, `${p}51-total-twice-${order}-update-blocked`);
    await cancel(page);
    check(`total twice, ${label}${tag}: after Cancel the saved workspace is byte-for-byte unchanged`, (await raw(page)) === before);
  }
  await reload(page);
  check(`after reload${tag}: the saved sweep is still there; $3,500,000.00`, JSON.stringify(await sweepOf()) === JSON.stringify(s0) && (await total(page)) === "$3,500,000.00", await total(page));

  for (const [order, label] of ORDERS) {
    await upload(page, pdf(`okafor-sweep-short-whole-dollars-twice-${order}-2026-12-05.pdf`));
    check(`control, whole dollars twice, ${order.replace("-first", " page first")}${tag}: Update stays available`, (await page.getByTestId("update-blocked").count()) === 0 && (await page.getByTestId("overlap-update").isEnabled()));
    await cancel(page);
  }

  const [order, label] = phone ? ORDERS[0] : ORDERS[1];
  await upload(page, pdf(`okafor-sweep-full-total-twice-${order}-2026-12-05.pdf`));
  check(`control, full statement with its total twice, ${label}${tag}: Update is available`, (await page.getByTestId("update-blocked").count()) === 0 && (await page.getByTestId("overlap-update").isEnabled()));
  await page.getByTestId("overlap-update").check();
  await add(page);
  await reload(page);
  const s = await saved(page);
  check(
    `control, ${label}${tag}: it updates the account, sweep included: $3,454,137.00 after reload`,
    s.accounts.length === 1 && s.holdings.length === 3 && (await sweepOf())?.nativeMarketValue === 2 && (await total(page)) === "$3,454,137.00",
    { accounts: s.accounts.length, holdings: s.holdings.length, total: await total(page) }
  );
  await shot(page, `${p}52-total-twice-full-updated`);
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
  fs.writeFileSync(path.join(OUT, "results-round5.txt"), [`Origin: ${ORIGIN}`, `${passed}/${results.length} passed`, ...results].join("\n") + "\n");
  console.log(`${passed}/${results.length} passed`);
  process.exit(passed === results.length ? 0 : 1);
})();
