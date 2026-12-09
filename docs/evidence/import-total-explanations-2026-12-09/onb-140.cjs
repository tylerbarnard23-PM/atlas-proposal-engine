// #140 (corrected in the #141 review): how Stratovell explains the decisions it already makes about a statement's total. Fresh browser contexts,
// fictional statements only (reused from the #139 evidence). Usage: [SHARE=url] node onb-140.cjs <evidenceDir> <outDir> <origin>
//  A. the USD 2.00 shortfall (the total printed once, and twice in both page orders): one neutral badge and one Update
//     warning with the same currency and figures; never "Matches the statement's total"; no prompt to add a second
//     account; Update still blocked; Cancel leaves storage byte for byte; the sweep survives a reload.
//     Controls: whole dollars only keep Update available (both orders); an exact match says "Matches the statement's
//     total" and updates ($3,510,000.00 after reload).
//  B. saved currency explanations: USD/CAD totals, and unlabelled totals over USD and CAD holdings. Still open at
//     review, then the saved Import incomplete line (Accounts & Assets) and readiness (PDF Preview) name the currencies,
//     after a reload, and after a backup restored into a fresh browser and reloaded.
const { chromium, devices } = require("playwright");
const fs = require("node:fs");
const path = require("node:path");
const [EVIDENCE, OUT, ORIGIN] = process.argv.slice(2);
const KEY = "atlas-proposal-engine";
const DAY = path.join(EVIDENCE, "statement-first-onboarding-2026-12-09");
const pdf = (...p) => path.join(DAY, ...p);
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
const textOf = async (page, id) => ((await page.getByTestId(id).count()) ? squash(await page.getByTestId(id).first().innerText()) : "");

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

const SHORT = [
  // [label, file, rows, statement total]
  ["total printed once", pdf("pdfs", "okafor-sweep-missing-2026-12-05.pdf"), "USD 3,509,998.00", "USD 3,510,000.00"],
  ["total printed twice, rows page first", pdf("review-ed50b74", "pdfs", "okafor-sweep-short-total-twice-rows-first-2026-12-05.pdf"), "USD 3,454,135.00", "USD 3,454,137.00"],
  ["total printed twice, summary page first", pdf("review-ed50b74", "pdfs", "okafor-sweep-short-total-twice-summary-first-2026-12-05.pdf"), "USD 3,454,135.00", "USD 3,454,137.00"],
];
const NAME = "Okafor Sweep Brokerage (fictional)";

async function shortfall(browser, phone) {
  const p = phone ? "phone-" : "";
  const tag = phone ? " (phone)" : "";
  const { ctx, page } = await context(browser, phone);
  await start(page);
  await upload(page, pdf("pdfs", "okafor-sweep-2026-11-30.pdf"));
  await add(page);
  const sweepOf = async () => (await saved(page)).holdings.find((h) => h.identifier?.value === "SWEEP");
  const s0 = await sweepOf();
  check(`setup${tag}: the USD 2.00 sweep is saved; $3,500,000.00`, s0?.nativeMarketValue === 2 && (await total(page)) === "$3,500,000.00", await total(page));
  const before = await raw(page);

  for (const [label, file, rows, stated] of SHORT) {
    await upload(page, file);
    const gap = `add up to ${rows}, USD 2.00 short of the statement total of ${stated}`;
    const badge = await textOf(page, "import-total-not-exact");
    const row = await textOf(page, "account-total-status");
    const warning = await textOf(page, "update-blocked");
    const reason = await page.getByTestId("update-blocked").getAttribute("data-reason");
    const blocked = await textOf(page, "commit-blocked");
    const review = squash(await page.getByTestId("statement-review").innerText());
    check(
      `$2 short, ${label}${tag}: the badge is neutral, with the currency and the amount short, never "Matches the statement's total", and attributes no cause`,
      badge === `Not an exact match. 2 rows ${gap}.` && !review.includes("Matches the statement's total") && !/rounding/i.test(review),
      badge
    );
    check(`$2 short, ${label}${tag}: the account row says the same ("USD 2.00 short of the statement total")`, row === "USD 2.00 short of the statement total", row);
    check(
      `$2 short, ${label}${tag}: one Update warning gives the currency, the amount short and why Update is blocked; Update stays disabled`,
      reason === "cents" &&
        warning === `Update isn't available: the rows ${gap}. An update replaces saved positions, so it must match its statement total to the cent. ${NAME}'s saved positions are kept.` &&
        !review.includes("wasn't read completely") &&
        (await page.getByTestId("overlap-update").isDisabled()),
      warning
    );
    check(
      `$2 short, ${label}${tag}: no prompt to add a second account`,
      blocked === `${NAME} may already be in this household as ${NAME}, and Update isn't available for this statement. Cancel keeps ${NAME} as saved.`,
      blocked
    );
    if (label === "total printed once") {
      await shot(page, `${p}71-shortfall-review`);
      await page.getByTestId("update-blocked").scrollIntoViewIfNeeded();
      await shot(page, `${p}71-shortfall-update-warning`, false);
    }
    await cancel(page);
    check(`$2 short, ${label}${tag}: after Cancel the saved workspace is byte for byte unchanged`, (await raw(page)) === before);
  }
  await reload(page);
  check(`after reload${tag}: the saved sweep is still there; $3,500,000.00`, JSON.stringify(await sweepOf()) === JSON.stringify(s0) && (await total(page)) === "$3,500,000.00", await total(page));

  for (const order of ["rows-first", "summary-first"]) {
    await upload(page, pdf("review-ed50b74", "pdfs", `okafor-sweep-short-whole-dollars-twice-${order}-2026-12-05.pdf`));
    const badge = await textOf(page, "import-total-not-exact");
    check(
      `control, whole dollars only, ${order.replace("-first", " page first")}${tag}: Update stays available; the badge is neutral, not "Matches"`,
      (await page.getByTestId("update-blocked").count()) === 0 && (await page.getByTestId("overlap-update").isEnabled()) && badge === "Not an exact match. 2 rows add up to USD 3,454,135.00, USD 2.00 short of the statement total of USD 3,454,137.00.",
      badge
    );
    await cancel(page);
  }

  await upload(page, pdf("pdfs", "okafor-sweep-complete-2026-12-05.pdf"));
  const exact = squash(await page.getByTestId("statement-review").innerText());
  check(
    `control, exact match${tag}: "Matches the statement's total"; the row says accounted for; Update is available`,
    exact.includes("Matches the statement's total. 3 rows add up to $3,510,000.00, the total the statement states.") &&
      (await textOf(page, "account-total-status")) === "accounted for" &&
      (await page.getByTestId("update-blocked").count()) === 0 &&
      (await page.getByTestId("overlap-update").isEnabled())
  );
  await page.getByTestId("overlap-update").check();
  await add(page);
  await reload(page);
  const s = await saved(page);
  check(`control, exact match${tag}: it updates the account, sweep included: $3,510,000.00 after reload`, s.accounts.length === 1 && s.holdings.length === 3 && (await sweepOf())?.nativeMarketValue === 2 && (await total(page)) === "$3,510,000.00", await total(page));
  await ctx.close();
}

const CURRENCY = [
  {
    name: "USD and CAD totals",
    file: (order) => pdf("review-c692215", "pdfs", `okafor-sweep-short-usd-cad-${order}-2026-12-05.pdf`),
    reason: "its account total is printed in different currencies (CAD and USD), so the import can't be checked against it and its completeness is unknown",
    badge: "The statement's account total is printed in different currencies (CAD and USD), so the rows can't be checked against it.",
    problem: { kind: "conflict", currencies: ["CAD", "USD"] },
    shot: "72-saved-conflict",
  },
  {
    name: "unlabelled totals over USD and CAD holdings",
    file: (order) => pdf("review-c692215", "pdfs", `okafor-sweep-mixed-unlabelled-${order}-2026-12-05.pdf`),
    reason: "its account total doesn't state a currency and its holdings are in several currencies (CAD, USD), so the import can't be checked against it and its completeness is unknown",
    badge: "The statement's account total doesn't state a currency and its holdings are in several currencies (CAD, USD), so the rows can't be checked against it.",
    problem: { kind: "unknown", holdingCurrencies: ["CAD", "USD"] },
    shot: "73-saved-unknown",
  },
];

// #141 review: the readiness advice covers a total that can't be used, not only missing or unreadable rows.
const ADVICE = "or the total itself can't be used (none was found, or its currency is conflicting or not stated)";

async function savedLines(page) {
  await page.goto(`${ORIGIN}/accounts-assets`, { waitUntil: "networkidle" });
  const notice = squash(await page.getByRole("alert").filter({ hasText: "Import incomplete:" }).first().innerText());
  await page.goto(`${ORIGIN}/pdf-preview`, { waitUntil: "networkidle" });
  await page.getByText("Imported documents fully accounted for", { exact: true }).first().waitFor();
  const readiness = squash(await page.getByText("Imported documents fully accounted for", { exact: true }).first().locator("xpath=ancestor::li[1]").innerText());
  return { notice, readiness };
}

async function currency(browser, phone, c, order) {
  const p = phone ? "phone-" : "";
  const tag = `${phone ? " (phone)" : ""}, ${order.replace("-first", " page first")}`;
  const { ctx, page } = await context(browser, phone);
  await start(page);
  const file = c.file(order);
  const fileName = path.basename(file);
  const line = `${fileName}: ${c.reason}`;
  await upload(page, file);
  const review = squash(await page.getByTestId("statement-review").innerText());
  check(
    `${c.name}${tag}: at review, the badge explains it once and Still open names the currencies`,
    (await textOf(page, "import-total-currency-problem")).includes(c.badge) &&
      (await textOf(page, "import-review-open")).includes(line) &&
      !review.includes("no stated total") &&
      !review.includes("can't be checked against the holdings"),
    await textOf(page, "import-review-open")
  );
  if (!phone || order === "rows-first") await shot(page, `${p}${c.shot}-review`);
  await add(page);
  const ok = (l) => l.notice.includes(`Import incomplete: ${line}.`) && l.readiness.includes(line) && l.readiness.includes(ADVICE) && !l.notice.includes("no stated total") && !l.readiness.includes("no stated total");
  const rec = async (pg) => (await saved(pg)).sourceDocuments.find((d) => d.fileName === fileName)?.importCompleteness;
  const first = await savedLines(page);
  check(`${c.name}${tag}: saved: Import incomplete (Accounts & Assets) and readiness (PDF Preview) name the currencies`, ok(first) && JSON.stringify((await rec(page))?.currencyProblem) === JSON.stringify(c.problem), first);
  await page.goto(`${ORIGIN}/accounts-assets`, { waitUntil: "networkidle" });
  await shot(page, `${p}${c.shot}-accounts-${order}`, false);
  await page.goto(`${ORIGIN}/pdf-preview`, { waitUntil: "networkidle" });
  await page.getByText("Imported documents fully accounted for", { exact: true }).first().scrollIntoViewIfNeeded();
  await shot(page, `${p}${c.shot}-readiness-${order}`, false);
  await page.reload({ waitUntil: "networkidle" });
  const after = await savedLines(page);
  check(`${c.name}${tag}: after a reload, the same`, ok(after) && JSON.stringify(after) === JSON.stringify(first), after.notice);

  // A backup exported here, restored into a fresh, empty browser, then reloaded.
  await page.goto(`${ORIGIN}/settings`, { waitUntil: "networkidle" });
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Export workspace backup" }).click()]);
  const backup = path.join(OUT, `backup-${p}${c.shot}-${order}.json`);
  await download.saveAs(backup);
  const fresh = await context(browser, phone);
  await fresh.page.goto(`${ORIGIN}/settings`, { waitUntil: "networkidle" });
  await fresh.page.getByTestId("backup-file").setInputFiles(backup);
  await fresh.page.getByTestId("backup-preview").waitFor();
  await fresh.page.getByTestId("backup-replace").click();
  await fresh.page.waitForFunction(([k, f]) => (JSON.parse(localStorage.getItem(k) ?? "{}")?.state?.sourceDocuments ?? []).some((d) => d.fileName === f), [KEY, fileName]);
  await fresh.page.reload({ waitUntil: "networkidle" });
  const restored = await savedLines(fresh.page);
  check(
    `${c.name}${tag}: after a backup restore into a fresh browser and a reload, the same`,
    ok(restored) && JSON.stringify(restored) === JSON.stringify(first) && JSON.stringify((await rec(fresh.page))?.currencyProblem) === JSON.stringify(c.problem),
    restored.notice
  );
  await fresh.ctx.close();
  fs.rmSync(backup, { force: true });
  await ctx.close();
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();
  try {
    for (const phone of [false, true]) {
      await shortfall(browser, phone);
      for (const c of CURRENCY) for (const order of ["rows-first", "summary-first"]) await currency(browser, phone, c, order);
    }
  } catch (e) {
    check("script", false, String(e).split("\n")[0]);
  } finally {
    await browser.close();
  }
  const passed = results.filter((r) => r.startsWith("PASS")).length;
  fs.writeFileSync(path.join(OUT, "results-140.txt"), [`Origin: ${ORIGIN}`, `${passed}/${results.length} passed`, ...results].join("\n") + "\n");
  console.log(`${passed}/${results.length} passed`);
  process.exit(passed === results.length ? 0 : 1);
})();
