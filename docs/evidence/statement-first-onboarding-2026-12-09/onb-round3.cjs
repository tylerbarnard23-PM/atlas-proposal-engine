// #139, the review of bad7482: focused browser checks in fresh contexts, fictional data only.
// Usage: [SHARE=url] node onb-round3.cjs <pdfDir> <outDir> <origin>
//  I. the USD 2.00 sweep: an update without it is refused with the USD 2.00 difference; Cancel and reload keep the sweep;
//     the fully reconciled statement then updates the account.
//  J. two declared accounts with equal totals and no second header: stops in onboarding and the Import Center;
//     controls: a repeated page header (one account) and two identified accounts with equal balances (two accounts).
//  K. USD and CAD accounts: subtotals by currency in review and Values review; the household total is labelled USD.
//  L. a real two-tab retry: tab B holds the workspace's Web Lock and edits the household; tab A's Add queues behind it,
//     is refused when B's save lands first, and succeeds on retry; both tabs agree after reload.
const { chromium, devices } = require("playwright");
const fs = require("node:fs");
const path = require("node:path");
const [PDFS, OUT, ORIGIN] = process.argv.slice(2);
const KEY = "atlas-proposal-engine";
const LOCK = `stratovell-workspace:${KEY}`;
const pdf = (n) => path.join(PDFS, n);
const results = [];
const check = (name, pass, detail = "") => {
  const d = typeof detail === "string" ? detail : JSON.stringify(detail);
  results.push(`${pass ? "PASS" : "FAIL"}  ${name}${d ? `: ${d}` : ""}`);
  console.log(results.at(-1));
};
const squash = (t) => String(t).replace(/\s+/g, " ").trim();

async function context(browser, phone) {
  const ctx = await browser.newContext(phone ? { ...devices["iPhone 13"] } : { viewport: { width: 1360, height: 900 }, deviceScaleFactor: 2 });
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

async function sweep(browser, phone) {
  const p = phone ? "phone-" : "";
  const tag = phone ? " (phone)" : "";
  const { ctx, page } = await context(browser, phone);
  await start(page);
  await upload(page, pdf("okafor-sweep-2026-11-30.pdf"));
  await add(page);
  const sweepOf = async () => (await saved(page)).holdings.find((h) => h.identifier?.value === "SWEEP");
  const s0 = await sweepOf();
  check(`sweep${tag}: the USD 2.00 sweep is saved in a $3,500,000.00 account`, s0?.nativeMarketValue === 2 && (await total(page)) === "$3,500,000.00", await total(page));
  const before = await raw(page);

  await upload(page, pdf("okafor-sweep-missing-2026-12-05.pdf"));
  const acct = squash(await page.getByTestId("import-review-account").first().innerText());
  check(
    `sweep missing${tag}: the review shows the $2.00 difference beside the statement total`,
    /recognized \$3,509,998\.00 · statement total \$3,510,000\.00 · accounted for within rounding \(difference \$2\.00\)/.test(acct),
    acct
  );
  const blocked = squash(await page.getByTestId("update-blocked").innerText());
  check(
    `sweep missing${tag}: Update is unavailable, naming the USD 2.00 difference`,
    /Update isn't available/.test(blocked) &&
      /rows add up to USD 3,509,998\.00 but its statement total is USD 3,510,000\.00: a USD 2\.00 difference, and an update must match its statement total to the cent/i.test(blocked) &&
      (await page.getByTestId("overlap-update").isDisabled()),
    blocked
  );
  await shot(page, `${p}31-sweep-update-blocked`);
  await page.getByTestId("cancel-statement").click();
  await page.getByTestId("statement-next").waitFor();
  check(`sweep missing${tag}: after Cancel the saved workspace is byte-for-byte unchanged`, (await raw(page)) === before);
  await reload(page);
  check(`sweep missing${tag}: after reload the sweep is still saved; total $3,500,000.00`, JSON.stringify(await sweepOf()) === JSON.stringify(s0) && (await total(page)) === "$3,500,000.00", await total(page));

  await upload(page, pdf("okafor-sweep-complete-2026-12-05.pdf"));
  check(`sweep complete${tag}: Update is available`, (await page.getByTestId("update-blocked").count()) === 0 && (await page.getByTestId("overlap-update").isEnabled()));
  await page.getByTestId("overlap-update").check();
  await add(page);
  await reload(page);
  const s = await saved(page);
  check(
    `sweep complete${tag}: replaces the account, sweep included: one account, $3,510,000.00 after reload`,
    s.accounts.length === 1 && s.holdings.length === 3 && (await sweepOf())?.nativeMarketValue === 2 && (await total(page)) === "$3,510,000.00",
    { accounts: s.accounts.length, holdings: s.holdings.length, total: await total(page) }
  );
  await shot(page, `${p}32-sweep-updated`);
  await ctx.close();
}

async function declared(browser, phone) {
  const p = phone ? "phone-" : "";
  const tag = phone ? " (phone)" : "";
  for (const [file, re, label] of [
    ["okafor-declared-two-equal-2026-11-30.pdf", /it says it holds 2 accounts but names only one account/, "declared"],
    ["okafor-undeclared-two-equal-2026-11-30.pdf", /it states 2 account totals, each closing a different group of rows/, "undeclared"],
  ]) {
    const { ctx, page } = await context(browser, phone);
    await start(page);
    const before = await raw(page);
    await upload(page, pdf(file));
    const msg = squash(await page.getByTestId("statement-unattributed").innerText());
    check(
      `${label} two equal totals${tag}: onboarding stops and asks for separate account statements`,
      re.test(msg) && /supply one account statement at a time/.test(msg) && (await page.getByTestId("commit-statement").count()) === 0 && (await page.getByTestId("import-review-account").count()) === 0,
      msg
    );
    check(`${label} two equal totals${tag}: nothing is saved`, (await raw(page)) === before);
    if (label === "declared") await shot(page, `${p}33-declared-stopped`);
    if (!phone) {
      await page.goto(`${ORIGIN}/import-center`, { waitUntil: "networkidle" });
      await page.getByRole("button", { name: "PDF statement" }).click();
      await page.locator('input[type="file"][accept*="pdf"]').first().setInputFiles(pdf(file));
      await page.getByTestId("import-unattributed").waitFor();
      const ic = squash(await page.getByTestId("import-unattributed").innerText());
      check(
        `${label} two equal totals (Import Center): stops with the same reason; no Add or Load action; nothing saved`,
        re.test(ic) && /supply one account statement at a time/.test(ic) && (await page.getByRole("button", { name: /Add to current client|Load as new client/ }).count()) === 0 && (await saved(page)).accounts.length === 0,
        ic
      );
      if (label === "declared") await shot(page, "34-declared-import-center", false);
    }
    await ctx.close();
  }

  // Controls.
  {
    const { ctx, page } = await context(browser, phone);
    await start(page);
    await upload(page, pdf("okafor-repeated-header-2026-11-30.pdf"));
    const review = (await page.getByTestId("import-review-account").allInnerTexts()).map(squash);
    check(
      `repeated page header${tag}: one account, matched to its one $1,000,000.00 total`,
      review.length === 1 && /statement total \$1,000,000\.00 · accounted for/.test(review[0]) && (await page.getByTestId("statement-unattributed").count()) === 0,
      review
    );
    await add(page);
    await reload(page);
    check(`repeated page header${tag}: added and saved as one account`, (await page.getByTestId("household-account").count()) === 1 && (await total(page)) === "$1,000,000.00", await total(page));
    await ctx.close();
  }
  {
    const { ctx, page } = await context(browser, phone);
    await start(page);
    await upload(page, pdf("okafor-equal-balances-2026-11-30.pdf"));
    const review = (await page.getByTestId("import-review-account").allInnerTexts()).map(squash);
    check(
      `equal balances${tag}: two identified accounts, each $500,000.00 and accounted for`,
      review.length === 2 && review.every((r) => /statement total \$500,000\.00 · accounted for/.test(r)) && /4417/.test(squash(await page.getByTestId("statement-commit").innerText())) && /8823/.test(squash(await page.getByTestId("statement-commit").innerText())),
      review
    );
    await add(page);
    await reload(page);
    check(`equal balances${tag}: two accounts saved; $1,000,000.00`, (await page.getByTestId("household-account").count()) === 2 && (await total(page)) === "$1,000,000.00", await total(page));
    await shot(page, `${p}35-equal-balances-added`);
    await ctx.close();
  }
}

async function usdCad(browser, phone) {
  const p = phone ? "phone-" : "";
  const tag = phone ? " (phone)" : "";
  const { ctx, page } = await context(browser, phone);
  await start(page);
  await upload(page, pdf("okafor-usd-cad-2026-11-30.pdf"));
  const sub = squash(await page.getByTestId("import-currency-subtotals").innerText());
  check(
    `USD/CAD${tag}: the review shows verified subtotals by currency, not a sum`,
    /Each account matches its own total\./.test(sub) && /Verified by currency: CAD 150,000\.00 and USD 3,454,135\.00\./.test(sub) && !/3,604,135/.test(await page.content()),
    sub
  );
  const commit = squash(await page.getByTestId("statement-commit").innerText());
  check(
    `USD/CAD${tag}: the CAD account shows its own amount and its converted USD value, labelled`,
    /Okafor Canadian Account \(fictional\) \(•••• 3131\): 2 holdings, CAD 150,000\.00 \(\$109,800\.00 converted\)/.test(commit),
    commit.slice(0, 400)
  );
  await shot(page, `${p}36-usd-cad-review`);
  await add(page);
  const verify = async (when) => {
    const s = await saved(page);
    const accts = (await page.getByTestId("household-account-value").allInnerTexts()).map(squash);
    const foot = squash(await page.locator('[data-testid="household-accounts"] tfoot').innerText());
    check(
      `USD/CAD${tag}: ${when}: saved completeness by currency; household total labelled USD and converted ($3,563,935.00)`,
      JSON.stringify(s.sourceDocuments[0].importCompleteness) === JSON.stringify({ status: "complete", unreadableRows: 0, byCurrency: [{ currency: "CAD", stated: 150000, extracted: 150000 }, { currency: "USD", stated: 3454135, extracted: 3454135 }] }) &&
        /Household total \(USD\)/.test(foot) && (await total(page)) === "$3,563,935.00" && accts.some((a) => /^CAD 150,000\.00 \$109,800\.00 converted$/.test(a)),
      { accts, foot }
    );
  };
  await verify("after Add");
  await reload(page);
  await verify("after reload");
  await shot(page, `${p}37-usd-cad-household`);
  if (!phone) {
    await page.goto(`${ORIGIN}/accounts-assets`, { waitUntil: "networkidle" });
    const line = squash(await page.getByText(/okafor-usd-cad-2026-11-30\.pdf/).first().locator("xpath=..").innerText());
    check(
      "USD/CAD (Values review): the document line lists each currency's verified total, not a sum",
      /each account's lines add up to its own total: .*150,000\.00.* and .*3,454,135\.00.*, by currency/.test(line) && !/3,604,135/.test(line),
      line
    );
    await shot(page, "38-usd-cad-values-review", false);
  }
  await ctx.close();
}

async function twoTabs(browser) {
  const { ctx, page: a } = await context(browser, false);
  await start(a);
  // Let tab A's household save land, then open tab B on the same engagement.
  await a.waitForFunction((k) => JSON.parse(localStorage.getItem(k) ?? "{}")?.state?.client?.householdName === "Okafor Household", KEY);
  const b = await ctx.newPage();
  b.setDefaultTimeout(30000);
  await b.goto(`${ORIGIN}/onboarding`, { waitUntil: "networkidle" });
  await b.getByTestId("household-name").waitFor();
  check("two tabs: B opens the same engagement", (await b.getByTestId("household-name").inputValue()) === "Okafor Household");

  await upload(a, pdf("okafor-consolidated-2026-11-30.pdf"));
  // B takes the workspace's real Web Lock and holds it, then edits the household in its own UI: its save queues.
  await b.evaluate((name) => {
    window.__held = new Promise((granted) =>
      navigator.locks.request(name, () => {
        granted();
        return new Promise((release) => (window.__release = release));
      })
    );
    return window.__held;
  }, LOCK);
  await b.getByTestId("household-name").fill("Okafor Family Household");
  // A's Add queues behind B's save.
  await a.getByTestId("commit-statement").click();
  const queued = await a.evaluate((name) => navigator.locks.query().then((q) => q.pending.filter((l) => l.name === name).length), LOCK);
  check("two tabs: with B holding the lock, B's edit and A's Add both wait for it", queued >= 2, { pending: queued });
  await b.evaluate(() => window.__release());
  await a.getByTestId("commit-error").waitFor();
  const err = squash(await a.getByTestId("commit-error").innerText());
  const s1 = await saved(a);
  check(
    "two tabs: B's save lands first; A shows the other-tab error, nothing of A's is added, the statement stays for review",
    /Another Stratovell tab saved changes to this engagement first, so the statement wasn't added/.test(err) &&
      s1.client.householdName === "Okafor Family Household" && s1.accounts.length === 0 && (await a.getByTestId("statement-added").count()) === 0 && (await a.getByTestId("commit-statement").isEnabled()),
    { err, household: s1.client.householdName, accounts: s1.accounts.length }
  );
  check("two tabs: A now shows B's household name", /Okafor Family Household/.test(squash(await a.getByTestId("commit-destination").innerText())), squash(await a.getByTestId("commit-destination").innerText()));
  await shot(a, "39-two-tab-refused");
  await add(a);
  for (const [t, label] of [[a, "A"], [b, "B"]]) {
    await reload(t);
    const s = await saved(t);
    check(
      `two tabs: after the retry and a reload, tab ${label} shows B's household and A's two accounts, $4,019,135.00`,
      s.client.householdName === "Okafor Family Household" && s.accounts.length === 2 && (await t.getByTestId("household-account").count()) === 2 && (await total(t)) === "$4,019,135.00",
      { household: s.client.householdName, total: await total(t) }
    );
  }
  await shot(a, "40-two-tab-retry-saved");
  await ctx.close();
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();
  const only = process.env.ONLY;
  for (const phone of [false, true]) {
    if (!only || only === "sweep") await sweep(browser, phone);
    if (!only || only === "declared") await declared(browser, phone);
    if (!only || only === "usdcad") await usdCad(browser, phone);
  }
  if (!only || only === "tabs") await twoTabs(browser);
  await browser.close();
  const passed = results.filter((x) => x.startsWith("PASS")).length;
  results.push(`${passed}/${results.length} checks passed (${ORIGIN})`);
  fs.writeFileSync(path.join(OUT, "results-round3.txt"), results.join("\n") + "\n");
  console.log(results.at(-1));
})().catch((e) => {
  console.error(e);
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, "results-round3.txt"), results.join("\n") + `\nERROR ${e.message}\n`);
  process.exit(1);
});
