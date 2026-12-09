// #139, the review of 46fa4f4: focused browser checks in fresh contexts, fictional data only.
// Usage: [SHARE=url] node onb-round4.cjs <pdfDir> <outDir> <origin>
//  P. printed precision: "3,454,137.00 USD" and "USD 3,454,137.00" with the rows USD 2.00 short block Update; the saved
//     sweep survives Cancel and reload; "3,454,137 USD" (whole dollars) leaves Update available; the full statement
//     printed "3,454,137.00 USD" updates.
//  Q. USD accounts, CAD household total: the review and Accounts & Assets show the USD account sum and the CAD household
//     total apart, explained; the saved record keeps both after a reload and after a backup restored into a fresh browser.
//  R. a single-account statement with a "consolidating two accounts" footer saves through onboarding and the Import
//     Center; an explicitly declared document with a missing header still stops in both.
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

async function precision(browser, phone) {
  const p = phone ? "phone-" : "";
  const tag = phone ? " (phone)" : "";
  const { ctx, page } = await context(browser, phone);
  await start(page);
  await upload(page, pdf("okafor-sweep-2026-11-30.pdf"));
  await add(page);
  const sweepOf = async () => (await saved(page)).holdings.find((h) => h.identifier?.value === "SWEEP");
  const s0 = await sweepOf();
  check(`precision${tag}: the USD 2.00 sweep is saved; $3,500,000.00`, s0?.nativeMarketValue === 2 && (await total(page)) === "$3,500,000.00", await total(page));
  const before = await raw(page);

  for (const [file, printed] of [
    ["okafor-sweep-short-usd-suffix-2026-12-05.pdf", "3,454,137.00 USD"],
    ["okafor-sweep-short-usd-prefix-2026-12-05.pdf", "USD 3,454,137.00"],
  ]) {
    await upload(page, pdf(file));
    const acct = squash(await page.getByTestId("import-review-account").first().innerText());
    const blocked = squash(await page.getByTestId("update-blocked").innerText());
    check(
      `precision${tag}: "${printed}" with the rows $2 short: the review shows the $2.00 difference and Update is unavailable, naming it`,
      /statement total \$3,454,137\.00 · accounted for within rounding \(difference \$2\.00\)/.test(acct) &&
        /Its rows add up to USD 3,454,135\.00 but its statement total is USD 3,454,137\.00: a USD 2\.00 difference, and an update must match its statement total to the cent/.test(blocked) &&
        (await page.getByTestId("overlap-update").isDisabled()),
      { acct, blocked }
    );
    if (printed.endsWith("USD")) await shot(page, `${p}41-suffix-update-blocked`);
    await cancel(page);
    check(`precision${tag}: "${printed}": after Cancel the saved workspace is byte-for-byte unchanged`, (await raw(page)) === before);
  }
  await reload(page);
  check(`precision${tag}: after reload the saved sweep is still there; $3,500,000.00`, JSON.stringify(await sweepOf()) === JSON.stringify(s0) && (await total(page)) === "$3,500,000.00", await total(page));

  await upload(page, pdf("okafor-sweep-short-whole-dollars-2026-12-05.pdf"));
  check(`precision${tag}: whole dollars ("3,454,137 USD"): Update stays available`, (await page.getByTestId("update-blocked").count()) === 0 && (await page.getByTestId("overlap-update").isEnabled()));
  await cancel(page);

  await upload(page, pdf("okafor-sweep-full-usd-suffix-2026-12-05.pdf"));
  check(`precision${tag}: the full statement printed "3,454,137.00 USD": Update is available`, (await page.getByTestId("update-blocked").count()) === 0 && (await page.getByTestId("overlap-update").isEnabled()));
  await page.getByTestId("overlap-update").check();
  await add(page);
  await reload(page);
  const s = await saved(page);
  check(
    `precision${tag}: it updates the account, sweep included: $3,454,137.00 after reload`,
    s.accounts.length === 1 && s.holdings.length === 3 && (await sweepOf())?.nativeMarketValue === 2 && (await total(page)) === "$3,454,137.00",
    { accounts: s.accounts.length, holdings: s.holdings.length, total: await total(page) }
  );
  await ctx.close();
}

const SAVED_CAD = { status: "complete", stated: 4019135, extracted: 4019135, currency: "USD", unreadableRows: 0, uncomparedHouseholdTotal: { amount: 5490621.58, currency: "CAD" } };
const sameJson = (a, b) => {
  const sort = (v) => (v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sort(v[k])])) : v);
  return JSON.stringify(sort(a)) === JSON.stringify(sort(b));
};

async function cadHousehold(browser, phone) {
  const p = phone ? "phone-" : "";
  const tag = phone ? " (phone)" : "";
  const { ctx, page } = await context(browser, phone);
  await start(page);
  await upload(page, pdf("okafor-cad-household-2026-11-30.pdf"));
  const badge = squash(await page.getByTestId("import-household-uncompared").innerText());
  check(
    `CAD household${tag}: the review shows the verified USD account sum and the CAD household total apart, and why`,
    /Each account matches its own total\. Verified account total: USD 4,019,135\.00 \(12 rows\)\./.test(badge) &&
      /The statement's household total, CAD 5,490,621\.58, is in another currency: the two can't be compared without the statement's exchange rate, so the household total isn't used as a check\./.test(badge) &&
      !/\$5,490,621\.58/.test(squash(await page.getByTestId("statement-review").innerText())),
    badge
  );
  await shot(page, `${p}42-cad-household-review`);
  await add(page);
  const verify = async (when) => {
    const s = await saved(page);
    const foot = squash(await page.locator('[data-testid="household-accounts"] tfoot').innerText());
    check(
      `CAD household${tag}: ${when}: the saved record keeps USD 4,019,135 and CAD 5,490,621.58 apart; household total (USD) $4,019,135.00`,
      sameJson(s.sourceDocuments[0].importCompleteness, SAVED_CAD) && s.sourceDocuments[0].extraction.reconciliation.netWorthStated === 4019135 && /Household total \(USD\) 12 \$4,019,135\.00/.test(foot),
      { completeness: s.sourceDocuments[0].importCompleteness, foot }
    );
  };
  await verify("after Add");
  await reload(page);
  await verify("after reload");
  if (!phone) {
    const valuesLine = async () => {
      await page.goto(`${ORIGIN}/accounts-assets`, { waitUntil: "networkidle" });
      return squash(await page.getByText(/okafor-cad-household-2026-11-30\.pdf/).first().locator("xpath=..").innerText());
    };
    const line = await valuesLine();
    const lineOk = (l) => /verified account total \$4,019,135\.00\. The statement's household total, CAD 5,490,621\.58, couldn't be compared with it without the statement's exchange rate, so it isn't used as a check\./.test(l);
    check("CAD household (Accounts & Assets): the import line states both figures and that they couldn't be compared", lineOk(line), line);
    await shot(page, "43-cad-household-values-review", false);

    // Export a backup, then restore it into a fresh, empty browser profile.
    await page.goto(`${ORIGIN}/settings`, { waitUntil: "networkidle" });
    const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Export workspace backup" }).click()]);
    const file = path.join(OUT, "cad-household-backup.json");
    await download.saveAs(file);
    const fresh = await context(browser, false);
    await fresh.page.goto(`${ORIGIN}/settings`, { waitUntil: "networkidle" });
    await fresh.page.getByTestId("backup-file").setInputFiles(file);
    await fresh.page.getByTestId("backup-preview").waitFor();
    await fresh.page.getByTestId("backup-replace").click();
    await fresh.page.waitForFunction((k) => (JSON.parse(localStorage.getItem(k) ?? "{}")?.state?.sourceDocuments ?? []).some((d) => d.fileName === "okafor-cad-household-2026-11-30.pdf"), KEY);
    await fresh.page.reload({ waitUntil: "networkidle" });
    const r = await saved(fresh.page);
    await fresh.page.goto(`${ORIGIN}/accounts-assets`, { waitUntil: "networkidle" });
    const restoredLine = squash(await fresh.page.getByText(/okafor-cad-household-2026-11-30\.pdf/).first().locator("xpath=..").innerText());
    check(
      "CAD household (backup restored into a fresh browser, then reloaded): the saved record and the import line keep both figures apart",
      sameJson(r.sourceDocuments[0].importCompleteness, SAVED_CAD) && r.sourceDocuments[0].extraction.reconciliation.uncomparedHouseholdTotal?.currency === "CAD" && r.accounts.length === 2 && lineOk(restoredLine),
      { completeness: r.sourceDocuments[0].importCompleteness, restoredLine }
    );
    await shot(fresh.page, "44-cad-household-restored", false);
    await fresh.ctx.close();
    fs.rmSync(file, { force: true });
  }
  await ctx.close();
}

async function declarations(browser, phone) {
  const p = phone ? "phone-" : "";
  const tag = phone ? " (phone)" : "";
  {
    const { ctx, page } = await context(browser, phone);
    await start(page);
    await upload(page, pdf("okafor-brokerage-footer-guide-2026-11-30.pdf"));
    const review = (await page.getByTestId("import-review-account").allInnerTexts()).map(squash);
    check(
      `footer guide${tag}: a single-account statement mentioning "consolidating two accounts" isn't stopped`,
      (await page.getByTestId("statement-unattributed").count()) === 0 && review.length === 1 && /statement total \$3,454,135\.00 · accounted for/.test(review[0]),
      review
    );
    await add(page);
    await reload(page);
    check(`footer guide${tag}: added through onboarding; one account, $3,454,135.00 after reload`, (await page.getByTestId("household-account").count()) === 1 && (await total(page)) === "$3,454,135.00", await total(page));
    await shot(page, `${p}45-footer-guide-added`);
    await ctx.close();
  }
  if (!phone) {
    // The Import Center, in a fresh blank household: the same statement isn't stopped and adds its one account.
    const { ctx, page } = await context(browser, false);
    await start(page);
    await page.waitForFunction((k) => JSON.parse(localStorage.getItem(k) ?? "{}")?.state?.client?.householdName === "Okafor Household", KEY);
    await page.goto(`${ORIGIN}/import-center`, { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "PDF statement" }).click();
    await page.locator('input[type="file"][accept*="pdf"]').first().setInputFiles(pdf("okafor-brokerage-footer-guide-2026-11-30.pdf"));
    await page.getByTestId("import-review").waitFor();
    const stopped = await page.getByTestId("import-unattributed").count();
    await page.getByRole("button", { name: "Add to current client", exact: true }).click();
    await page.waitForFunction((k) => (JSON.parse(localStorage.getItem(k) ?? "{}")?.state?.accounts ?? []).length === 1, KEY);
    const s = await saved(page);
    check(
      "footer guide (Import Center): no stop; Add to current client saves its one account and 8 holdings",
      stopped === 0 && s.client.householdName === "Okafor Household" && s.accounts.length === 1 && s.holdings.length === 8 && s.sourceDocuments[0].fileName === "okafor-brokerage-footer-guide-2026-11-30.pdf",
      { stopped, accounts: s.accounts.length, holdings: s.holdings.length }
    );
    await shot(page, "46-footer-guide-import-center", false);
    await ctx.close();
  }
  for (const [file, label] of [
    ["okafor-declared-covers-two-2026-11-30.pdf", "\"This statement covers two accounts.\""],
    ["okafor-declared-two-equal-2026-11-30.pdf", "\"Consolidated statement: 2 accounts\""],
    ["okafor-undeclared-two-equal-2026-11-30.pdf", "undeclared, totals each closing a group of rows"],
  ]) {
    const { ctx, page } = await context(browser, phone);
    await start(page);
    const before = await raw(page);
    await upload(page, pdf(file));
    const msg = squash(await page.getByTestId("statement-unattributed").innerText());
    check(
      `${label}${tag}: still stops in onboarding; nothing saved`,
      /supply one account statement at a time/.test(msg) && (await page.getByTestId("commit-statement").count()) === 0 && (await raw(page)) === before,
      msg
    );
    if (!phone) {
      await page.goto(`${ORIGIN}/import-center`, { waitUntil: "networkidle" });
      await page.getByRole("button", { name: "PDF statement" }).click();
      await page.locator('input[type="file"][accept*="pdf"]').first().setInputFiles(pdf(file));
      await page.getByTestId("import-unattributed").waitFor();
      const ic = squash(await page.getByTestId("import-unattributed").innerText());
      check(
        `${label} (Import Center): still stops; no Add or Load action; nothing saved`,
        /supply one account statement at a time/.test(ic) && (await page.getByRole("button", { name: /Add to current client|Load as new client/ }).count()) === 0 && (await saved(page)).accounts.length === 0,
        ic
      );
    }
    await ctx.close();
  }
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();
  const only = process.env.ONLY;
  for (const phone of [false, true]) {
    if (!only || only === "precision") await precision(browser, phone);
    if (!only || only === "cad") await cadHousehold(browser, phone);
    if (!only || only === "declarations") await declarations(browser, phone);
  }
  await browser.close();
  const passed = results.filter((x) => x.startsWith("PASS")).length;
  results.push(`${passed}/${results.length} checks passed (${ORIGIN})`);
  fs.writeFileSync(path.join(OUT, "results-round4.txt"), results.join("\n") + "\n");
  console.log(results.at(-1));
})().catch((e) => {
  console.error(e);
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, "results-round4.txt"), results.join("\n") + `\nERROR ${e.message}\n`);
  process.exit(1);
});
