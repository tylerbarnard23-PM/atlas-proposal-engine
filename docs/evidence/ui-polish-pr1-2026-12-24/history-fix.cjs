// Codex review of 926f804 (P2) in the browser: after Prepare the next proposal, removing a holding that a version 1
// recommendation points at keeps that recommendation actionable in the working list (its relink/reject/delete card),
// while the rest stay under From earlier versions. Fictional Okafor backup, isolated origin, fresh context.
const { chromium, devices } = require("playwright");
const fs = require("node:fs"), path = require("node:path");
const O = process.env.ORIGIN ?? "http://pr1.localhost:3990";
const DEVICE = process.env.DEVICE ?? "desktop";
const DIR = __dirname, OUT = path.join(DIR, "out");
const R = { device: DEVICE, checks: [], errors: [] };
const sq = (t) => String(t ?? "").replace(/\s+/g, " ").trim();
const check = (id, pass, detail) => { R.checks.push({ id, pass: !!pass, detail }); console.log(`${pass ? "PASS" : "FAIL"} [${DEVICE}] ${id} ${JSON.stringify(detail ?? "").slice(0, 300)}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const browser = await chromium.launch();
  const opts = DEVICE === "mobile" ? { ...devices["iPhone 13"] } : { viewport: { width: 1360, height: 900 }, deviceScaleFactor: 1 };
  const ctx = await browser.newContext(opts);
  const page = await ctx.newPage();
  page.setDefaultTimeout(30_000);
  page.on("dialog", (d) => d.accept());
  page.on("pageerror", (e) => R.errors.push(String(e.message).slice(0, 300)));
  const go = async (p) => { await page.goto(O + p); await page.waitForLoadState("networkidle").catch(() => {}); await sleep(1000); };
  try {
    await go("/settings");
    await page.locator("[data-testid=backup-file]").setInputFiles(path.join(DIR, "okafor-repeat.json"));
    await page.locator("[data-testid=backup-preview]").waitFor();
    const other = page.locator("[data-testid=backup-other-client] input[type=checkbox]");
    if (await other.count()) await other.check();
    const firm = page.locator("[data-testid=backup-replace-firm]");
    if (await firm.count()) await firm.check();
    await page.locator("[data-testid=backup-replace]").click();
    await page.locator("[data-testid=backup-message]").waitFor();

    await go("/recommendations");
    await page.getByTestId("start-new-proposal-open").click();
    await page.getByTestId("start-new-proposal-confirm").click();
    await sleep(1200);
    const before = sq(await page.locator("[data-testid=version-history] > summary").innerText());
    check("after Prepare the next proposal: all 7 are history", /\(7\)/.test(before), before);

    // Remove the Vanguard Total Stock Market ETF holding, which a version 1 recommendation points at.
    await go("/accounts-assets");
    await page.getByText("Vanguard Total Stock Market ETF", { exact: false }).first().click();
    await sleep(800);
    await page.getByRole("button", { name: /^Remove/ }).last().click();
    await sleep(1500);

    await go("/recommendations");
    const all = page.getByRole("button", { name: "All recommendations" });
    if (await all.count()) await all.first().click();
    await sleep(800);
    const after = sq(await page.locator("[data-testid=version-history] > summary").innerText());
    check("the one that needs a fix leaves history: 6 remain", /\(6\)/.test(after), after);
    const group = page.locator("[data-testid=trade-group]").filter({ hasText: "Vanguard Total Stock Market ETF" });
    check("its card is back in the working list", (await group.count()) === 1, sq(await group.locator("[data-testid=trade-group-title]").innerText().catch(() => "")));
    await group.getByTestId("trade-group-details").click();
    await sleep(800);
    const card = page.locator("[id^=rec-]").filter({ hasText: "Vanguard Total Stock Market ETF" });
    check("its trade details show the removed-holding badge", /removed: review/i.test(sq(await card.innerText())), (sq(await card.innerText()).match(/linked holding [^ ]+ removed: review/i) ?? [""])[0]);
    await card.locator("[data-testid=rec-details] > summary").click().catch(() => {});
    await sleep(400);
    check("reject and delete are on its card", (await card.getByRole("button", { name: /^Reject/ }).count()) === 1 && (await card.getByRole("button", { name: /^Delete/ }).count()) === 1);
    await card.scrollIntoViewIfNeeded();
    await page.screenshot({ path: path.join(OUT, `${DEVICE}-history-fix.png`) });
    await card.getByRole("button", { name: /^Delete/ }).click();
    await sleep(1200);
    check("deleting it clears the link check from Still to resolve", !/holdings that are gone/.test(await page.locator("body").innerText()));
    const gone = sq(await page.locator("[data-testid=version-history] > summary").innerText());
    check("after deleting it, history still lists the other 6", /\(6\)/.test(gone), gone);
  } catch (e) {
    R.errors.push("RUN: " + String(e.message).slice(0, 400));
  }
  check("no page errors", R.errors.length === 0, R.errors);
  fs.writeFileSync(path.join(OUT, `history-fix-${DEVICE}.json`), JSON.stringify(R, null, 1));
  await browser.close();
})();
