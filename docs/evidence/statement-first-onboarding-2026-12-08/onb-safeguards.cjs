// Statement import safeguards (the review of 95a80e2 on #139), in fresh browser contexts, fictional data only.
// Usage: [SHARE=url] node onb-safeguards.cjs <pdfDir> <outDir> <origin>
//  E. consolidated Okafor statement: two accounts, each with its own total; $4,019,135.00 after Add and reload.
//  F. the same document without the IRA's account header: stops before commit; nothing saved.
//  G. an existing Beta holding: a statement with Beta unreadable can't update it (reasons shown, Update disabled);
//     Cancel and reload keep Beta; a complete, reconciled statement then updates it.
//  H. the browser refuses the write: an error, the statement stays for review, nothing saved; Add again succeeds and
//     survives a reload.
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
  await page.getByTestId("statement-commit").waitFor();
}
async function add(page) {
  await page.getByTestId("commit-statement").click();
  await page.getByTestId("statement-added").waitFor();
}

async function consolidated(browser, phone) {
  const p = phone ? "phone-" : "";
  const tag = phone ? " (phone)" : "";
  const { ctx, page } = await context(browser, phone);
  await start(page);
  await upload(page, pdf("okafor-consolidated-2026-11-30.pdf"));
  const review = (await page.getByTestId("import-review-account").allInnerTexts()).map(squash);
  check(
    `consolidated${tag}: each account reconciled against its own statement total`,
    review.length === 2 &&
      /Okafor Joint Brokerage \(fictional\) · recognized \$3,454,135\.00.*statement total \$3,454,135\.00 · accounted for/.test(review[0]) &&
      /Daniel Okafor Rollover IRA \(fictional\) · recognized \$565,000\.00.*statement total \$565,000\.00 · accounted for/.test(review[1]),
    review
  );
  const commit = squash(await page.getByTestId("statement-commit").innerText());
  check(
    `consolidated${tag}: two separate accounts, numbers and holdings shown before anything is saved`,
    /Okafor Joint Brokerage \(fictional\) \(•••• 4417\): 8 holdings, \$3,454,135\.00/.test(commit) && /Daniel Okafor Rollover IRA \(fictional\) \(•••• 8823\): 4 holdings, \$565,000\.00/.test(commit) && (await saved(page)).accounts.length === 0,
    commit.slice(0, 320)
  );
  await shot(page, `${p}21-consolidated-review`);
  await add(page);
  const check2 = async (when) => {
    const s = await saved(page);
    const [b, i] = s.accounts;
    check(
      `consolidated${tag}: ${when}: two accounts with their own IDs, 8 and 4 holdings, $4,019,135.00`,
      s.accounts.length === 2 && b.id !== i.id && s.holdings.filter((h) => h.accountId === b.id).length === 8 && s.holdings.filter((h) => h.accountId === i.id).length === 4 && (await total(page)) === "$4,019,135.00",
      { accounts: s.accounts.map((a) => a.accountNumberMasked), total: await total(page) }
    );
  };
  await check2("after Add");
  await page.reload({ waitUntil: "networkidle" });
  await page.getByTestId("household-total").waitFor();
  await check2("after reload");
  await shot(page, `${p}22-consolidated-added`);
  await ctx.close();
}

async function unattributed(browser, phone) {
  const p = phone ? "phone-" : "";
  const tag = phone ? " (phone)" : "";
  const { ctx, page } = await context(browser, phone);
  await start(page);
  const before = await raw(page);
  await upload(page, pdf("okafor-consolidated-unattributed-2026-11-30.pdf"));
  const msg = squash(await page.getByTestId("statement-unattributed").innerText());
  check(
    `unattributed${tag}: stops before commit and asks for one account statement at a time`,
    /can't be attributed to them reliably/.test(msg) && /supply one account statement at a time/.test(msg) && (await page.getByTestId("commit-statement").count()) === 0,
    msg
  );
  check(`unattributed${tag}: nothing is saved`, (await raw(page)) === before);
  check(
    `unattributed${tag}: no rows to review or edit; the stop is the review's first message`,
    (await page.getByTestId("import-review-account").count()) === 0 && (await page.getByTestId("cost-basis-input").count()) === 0 && (await page.getByTestId("statement-review").getByRole("alert").count()) === 1
  );
  await shot(page, `${p}23-unattributed-stopped`);
  await page.getByTestId("cancel-statement").click();
  await page.getByTestId("statement-file").waitFor({ state: "attached" });
  check(`unattributed${tag}: Choose another statement returns to the upload; the household is empty`, (await saved(page)).accounts.length === 0);
  if (!phone) {
    // The Import Center reads the same document and can't load it either.
    await page.goto(`${ORIGIN}/import-center`, { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "PDF statement" }).click();
    await page.locator('input[type="file"][accept*="pdf"]').first().setInputFiles(pdf("okafor-consolidated-unattributed-2026-11-30.pdf"));
    await page.getByTestId("import-unattributed").waitFor();
    const ic = squash(await page.getByTestId("import-unattributed").innerText());
    check(
      "unattributed (Import Center): stops with the same reason; no Add or Load action; nothing saved",
      /supply one account statement at a time/.test(ic) && (await page.getByRole("button", { name: /Add to current client|Load as new client/ }).count()) === 0 && (await saved(page)).accounts.length === 0,
      ic
    );
    await shot(page, "27-import-center-unattributed", false);
  }
  await ctx.close();
}

async function beta(browser, phone) {
  const p = phone ? "phone-" : "";
  const tag = phone ? " (phone)" : "";
  const { ctx, page } = await context(browser, phone);
  await start(page);
  await upload(page, pdf("okafor-two-fund-2026-11-30.pdf"));
  await add(page);
  const betaOf = async () => (await saved(page)).holdings.find((h) => h.identifier?.value === "BETAX");
  const beta0 = await betaOf();
  check(`Beta${tag}: saved at $200,000.00 in a $500,000.00 account`, beta0?.nativeMarketValue === 200000 && (await total(page)) === "$500,000.00", await total(page));
  const before = await raw(page);

  await upload(page, pdf("okafor-two-fund-beta-unreadable-2026-12-05.pdf"));
  const blocked = squash(await page.getByTestId("update-blocked").innerText());
  check(
    `Beta unreadable${tag}: Update is unavailable, with what needs attention`,
    /Update isn't available/.test(blocked) && /Its rows add up to USD 310,000\.00 but its statement total is USD 515,000\.00/.test(blocked) && /1 row couldn't be read: Beta Income Fund \(fictional\)/.test(blocked) && /saved positions are kept/.test(blocked) && (await page.getByTestId("overlap-update").isDisabled()),
    blocked
  );
  check(`Beta unreadable${tag}: Add stays disabled until a choice is made`, await page.getByTestId("commit-statement").isDisabled());
  await shot(page, `${p}24-update-blocked`);
  await page.getByTestId("cancel-statement").click();
  await page.getByTestId("statement-next").waitFor();
  check(`Beta unreadable${tag}: after Cancel the saved workspace is byte-for-byte unchanged; Beta kept`, (await raw(page)) === before && JSON.stringify(await betaOf()) === JSON.stringify(beta0));
  await page.reload({ waitUntil: "networkidle" });
  await page.getByTestId("household-total").waitFor();
  check(`Beta unreadable${tag}: after reload Beta is still $200,000.00; total $500,000.00`, JSON.stringify(await betaOf()) === JSON.stringify(beta0) && (await total(page)) === "$500,000.00", await total(page));

  await upload(page, pdf("okafor-two-fund-2026-12-05.pdf"));
  check(`complete statement${tag}: Update is available`, (await page.getByTestId("update-blocked").count()) === 0 && (await page.getByTestId("overlap-update").isEnabled()));
  await page.getByTestId("overlap-update").check();
  await add(page);
  await page.reload({ waitUntil: "networkidle" });
  await page.getByTestId("household-total").waitFor();
  const s = await saved(page);
  check(
    `complete statement${tag}: replaces the account: Beta $205,000.00, one account, $515,000.00 after reload`,
    s.accounts.length === 1 && s.holdings.length === 2 && (await betaOf())?.nativeMarketValue === 205000 && (await total(page)) === "$515,000.00",
    { accounts: s.accounts.length, holdings: s.holdings.length, total: await total(page) }
  );
  await ctx.close();
}

async function refused(browser, phone) {
  const p = phone ? "phone-" : "";
  const tag = phone ? " (phone)" : "";
  const { ctx, page } = await context(browser, phone);
  await start(page);
  await upload(page, pdf("okafor-consolidated-2026-11-30.pdf"));
  const before = await raw(page);
  await page.evaluate((k) => {
    const set = Storage.prototype.setItem;
    window.__restoreSet = () => (Storage.prototype.setItem = set);
    Storage.prototype.setItem = function (key, v) {
      if (key === k) throw new DOMException("The quota has been exceeded (fictional test).", "QuotaExceededError");
      return set.call(this, key, v);
    };
  }, KEY);
  await page.getByTestId("commit-statement").click();
  await page.getByTestId("commit-error").waitFor();
  const err = squash(await page.getByTestId("commit-error").innerText());
  check(
    `refused save${tag}: explained; no success shown; the statement stays for review`,
    /couldn't save the statement/.test(err) && /Nothing was added/.test(err) && (await page.getByTestId("statement-added").count()) === 0 && (await page.getByTestId("statement-commit").isVisible()) && (await page.getByTestId("commit-statement").isEnabled()),
    err
  );
  await page.evaluate(() => window.__restoreSet());
  check(`refused save${tag}: the saved workspace is unchanged`, (await raw(page)) === before);
  await shot(page, `${p}25-save-refused`);
  await add(page);
  await page.reload({ waitUntil: "networkidle" });
  await page.getByTestId("household-total").waitFor();
  check(`retry${tag}: Add again saves; after reload two accounts, $4,019,135.00`, (await page.getByTestId("household-account").count()) === 2 && (await total(page)) === "$4,019,135.00", await total(page));
  await shot(page, `${p}26-retry-saved`);
  await ctx.close();
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();
  for (const phone of [false, true]) {
    await consolidated(browser, phone);
    await unattributed(browser, phone);
    await beta(browser, phone);
    await refused(browser, phone);
  }
  await browser.close();
  const passed = results.filter((x) => x.startsWith("PASS")).length;
  results.push(`${passed}/${results.length} checks passed (${ORIGIN})`);
  fs.writeFileSync(path.join(OUT, "results-safeguards.txt"), results.join("\n") + "\n");
  console.log(results.at(-1));
})().catch((e) => {
  console.error(e);
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, "results-safeguards.txt"), results.join("\n") + `\nERROR ${e.message}\n`);
  process.exit(1);
});
