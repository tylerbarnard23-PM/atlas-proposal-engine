// #127: two Stratovell tabs on one origin, one saved workspace. Tab B saves a change; tab A, opened earlier, then
// edits something. Run against a build of main ("prev") and of this branch ("after"), each on its own isolated
// *.localhost origin in a fresh browser context, so no saved workspace is touched. Fictional seed data (the Blackwell
// sample household) plus fictional "Okafor" names typed in. No AI, connector or network call.
// Usage: node evidence-run.cjs <outDir> <origin> <prev|after>
const { chromium } = require("playwright");
const fs = require("node:fs");
const path = require("node:path");

const [OUT, ORIGIN, RUN] = process.argv.slice(2);
const KEY = "atlas-proposal-engine";
const results = [];
const check = (name, pass, detail = "") => {
  const d = typeof detail === "string" ? detail : JSON.stringify(detail);
  results.push({ run: RUN, name, pass: !!pass, detail: d });
  console.log(`${pass ? "PASS" : "FAIL"}  [${RUN}] ${name}${d ? `: ${d}` : ""}`);
};
const shot = (page, name) => page.screenshot({ path: path.join(OUT, `${RUN}-${name}.png`) });
const saved = async (page) => JSON.parse(await page.evaluate((k) => localStorage.getItem(k), KEY));
const holdingIn = (s, name) => s.state.holdings.find((h) => h.assetName === name);
const pause = (page, ms = 600) => page.waitForTimeout(ms);

async function open(ctx, label) {
  const page = await ctx.newPage();
  page.on("pageerror", (e) => console.error(`PAGEERROR ${label}`, e.message.slice(0, 300)));
  page.on("dialog", (d) => d.accept());
  page.setDefaultTimeout(20_000);
  await page.goto(`${ORIGIN}/accounts-assets`);
  await page.getByRole("heading", { name: "Accounts & Assets" }).waitFor();
  await pause(page, 800);
  return page;
}
/** Opens the holding detail drawer from the holdings table; `label` is the text the row shows, e.g. "AAPL · Equity". */
const drawerFor = async (page, label) => {
  await page.locator("tr", { hasText: label }).last().click();
  await page.getByText("Holding Detail").waitFor();
};
const closeDrawer = (page) => page.getByRole("button", { name: "Close" }).last().click();
const notesInput = (page) => page.locator("label", { hasText: /advisor notes/i }).locator("xpath=following::input[1]");
const notice = (page) => page.locator('[data-testid="tab-sync-notice"]');
async function addAccount(page, name) {
  await page.getByRole("button", { name: "Add account" }).first().click();
  await page.getByPlaceholder("e.g. Smith Family — Joint Brokerage").fill(name);
  await page.getByRole("button", { name: /^(Save|Add) account$/ }).last().click();
  await pause(page);
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 }, deviceScaleFactor: 1 });
  // Counts each tab's saves of the workspace key.
  await ctx.addInitScript((k) => {
    const orig = Storage.prototype.setItem;
    window.__saves = 0;
    Storage.prototype.setItem = function (key, value) {
      if (key === k && this === window.localStorage) window.__saves += 1;
      return orig.call(this, key, value);
    };
  }, KEY);

  const A = await open(ctx, "A");
  // 0. Video 2's situation: the advisor's tab stays quiet when another Stratovell page opens (the consent page Claude
  // opens, a second dashboard). Loading saves the same text back, which browsers don't announce to other tabs.
  await A.evaluate(() => (window.__saves = 0));
  for (const p of ["/oauth/authorize?client_id=x&redirect_uri=x&response_type=code&code_challenge=x&code_challenge_method=S256", "/dashboard"]) {
    const t = await ctx.newPage();
    await t.goto(ORIGIN + p);
    await pause(t, 2000);
    await t.close();
  }
  check("opening other Stratovell pages (consent page, dashboard) leaves the advisor's tab as it was", (await notice(A).count()) === 0 && (await A.evaluate(() => window.__saves)) === 0);
  const B = await open(ctx, "B");

  // 1. The issue's example: an answer saved in tab B, then an unrelated edit in tab A.
  await drawerFor(B, "AAPL · Equity");
  await notesInput(B).fill("Fictional answer recorded in tab B: cost basis confirmed with the Okafors");
  await B.getByRole("button", { name: "Confirm value" }).click();
  await closeDrawer(B);
  await pause(A);
  check("tab A shows that it now has tab B's change", (await notice(A).count()) > 0 && (await notice(A).getAttribute("data-kind")) === "updated", (await notice(A).count()) ? await notice(A).innerText() : "no notice");
  await shot(A, "01-tab-a-updated");
  await addAccount(A, "Fictional Okafor Joint Brokerage");
  let s = await saved(A);
  const aapl = s.state.holdings.find((h) => h.identifier?.value === "AAPL");
  check("after tab A's edit, tab B's answer is still saved", aapl?.advisorNotes?.includes("Fictional answer recorded in tab B") && aapl?.advisorVerification === "advisor_approved", { notes: aapl?.advisorNotes ?? null, verification: aapl?.advisorVerification });
  check("tab A's own edit is saved too", s.state.accounts.some((a) => a.name === "Fictional Okafor Joint Brokerage"));
  check("the store version is unchanged", s.version === 11, { version: s.version });
  await pause(B);
  check("tab B shows tab A's new account without a reload", (await B.getByText("Fictional Okafor Joint Brokerage").count()) > 0);
  await shot(B, "02-tab-b-has-a-account");

  // 2. A holding drawer open in tab A across a change saved in tab B.
  await drawerFor(A, "MSFT");
  await drawerFor(B, "MSFT");
  await notesInput(B).fill("Fictional note from tab B");
  await B.getByRole("button", { name: "Confirm value" }).click();
  await closeDrawer(B);
  await pause(A);
  await A.getByRole("button", { name: "Lock for proposal" }).click();
  await pause(A);
  await shot(A, "03-drawer-after-lock");
  s = await saved(A);
  const msft = s.state.holdings.find((h) => h.identifier?.value === "MSFT");
  check("a drawer opened before tab B's note keeps it when tab A locks the value", msft?.advisorNotes === "Fictional note from tab B" && msft?.advisorVerification === "locked_for_proposal", { notes: msft?.advisorNotes ?? null, verification: msft?.advisorVerification });
  await closeDrawer(A);

  // 3. Value-review Undo across a change saved in tab B to the same holding.
  await A.getByRole("button", { name: "Confirm Nestlé SA" }).click();
  await pause(A);
  const undoA = A.getByRole("button", { name: "Undo Nestlé SA" });
  check("tab A offers Undo for its own confirmation", (await undoA.count()) > 0);
  await drawerFor(B, "NESN.SW ·");
  await notesInput(B).fill("Fictional note on Nestlé from tab B");
  await B.getByRole("button", { name: "Save advisor override" }).click();
  await closeDrawer(B);
  await pause(A);
  const undoLeft = await undoA.count();
  if (undoLeft) await undoA.click();
  await pause(A);
  await shot(A, "04-undo-after-tab-b");
  s = await saved(A);
  const nestle = holdingIn(s, "Nestlé SA");
  check("tab A's Undo can't write its earlier copy over tab B's note", nestle?.advisorNotes === "Fictional note on Nestlé from tab B", { undoOffered: undoLeft > 0, notes: nestle?.advisorNotes ?? null });

  // 4. No echo: one save in tab B, then both tabs idle.
  await A.evaluate(() => (window.__saves = 0));
  await B.evaluate(() => (window.__saves = 0));
  await addAccount(B, "Fictional Okafor Rollover IRA");
  await pause(A, 2500);
  const savesA = await A.evaluate(() => window.__saves);
  const savesB = await B.evaluate(() => window.__saves);
  check("tab A writes nothing back after adopting tab B's save (no echo between tabs)", savesA === 0 && savesB >= 1, { savesA, savesB });

  // 5. Both tabs reload and read everything.
  await A.reload();
  await A.getByRole("heading", { name: "Accounts & Assets" }).waitFor();
  s = await saved(A);
  check("after a reload, every change from both tabs is there", ["Fictional Okafor Joint Brokerage", "Fictional Okafor Rollover IRA"].every((n) => s.state.accounts.some((a) => a.name === n)) && s.state.holdings.find((h) => h.identifier?.value === "AAPL")?.advisorNotes?.includes("tab B") && holdingIn(s, "Nestlé SA")?.advisorNotes?.includes("tab B"));

  // 6. A tab still running an older version: tab B (standing in for a newer deployment) saves version 12.
  const newer = await B.evaluate((k) => {
    const v = JSON.parse(localStorage.getItem(k));
    v.version = 12;
    v.state.client.preferredName = "Saved by a newer version (fictional)";
    const text = JSON.stringify(v);
    localStorage.setItem(k, text);
    return text;
  }, KEY);
  await pause(A);
  const newerShown = (await notice(A).count()) > 0 && (await notice(A).getAttribute("data-kind")) === "newer";
  await addAccount(A, "Fictional account added in the older tab");
  await shot(A, "05-newer-version");
  const after = await A.evaluate((k) => localStorage.getItem(k), KEY);
  check("a save from a newer version is never written over; tab A says to reload", after === newer && newerShown, { newerShown, unchanged: after === newer, version: JSON.parse(after).version });

  fs.writeFileSync(path.join(OUT, `results-${RUN}.json`), JSON.stringify(results, null, 2));
  console.log(`${RUN}: ${results.filter((r) => r.pass).length} of ${results.length}`);
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
