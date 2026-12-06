// #127, the review of 0a074fe: one coordinated write per workspace, seen in a real browser. Two Stratovell tabs on an
// isolated *.localhost origin, each scenario in a fresh browser context so no saved workspace is touched. A third page
// holds the workspace's real Web Lock so saves from both tabs queue behind it and overlap exactly. Fictional seed data
// (the Blackwell sample household) plus fictional "Okafor" names typed in. No AI, connector or network call.
// Usage: node locks-walk.cjs <outDir> <origin>
const { chromium } = require("playwright");
const fs = require("node:fs");
const path = require("node:path");

const [OUT, ORIGIN] = process.argv.slice(2);
const KEY = "atlas-proposal-engine";
const LOCK = `stratovell-workspace:${KEY}`;
const results = [];
const check = (name, pass, detail = "") => {
  const d = typeof detail === "string" ? detail : JSON.stringify(detail);
  results.push({ name, pass: !!pass, detail: d });
  console.log(`${pass ? "PASS" : "FAIL"}  ${name}${d ? `: ${d}` : ""}`);
};
const shot = (page, name) => page.screenshot({ path: path.join(OUT, `${name}.png`) });
const savedText = (page) => page.evaluate((k) => localStorage.getItem(k), KEY);
const saved = async (page) => JSON.parse(await savedText(page));
const pause = (page, ms = 600) => page.waitForTimeout(ms);
const notice = (page) => page.locator('[data-testid="tab-sync-notice"]');
const kindOf = async (page) => ((await notice(page).count()) ? notice(page).getAttribute("data-kind") : null);
const accountNames = (s) => s.state.accounts.map((a) => a.name);

async function open(ctx, label, route = "/accounts-assets", heading = "Accounts & Assets") {
  const page = await ctx.newPage();
  page.on("pageerror", (e) => console.error(`PAGEERROR ${label}`, e.message.slice(0, 300)));
  page.on("dialog", (d) => d.accept());
  page.setDefaultTimeout(20_000);
  await page.goto(`${ORIGIN}${route}`);
  await page.getByRole("heading", { name: heading }).first().waitFor();
  await pause(page, 800);
  return page;
}
async function addAccount(page, name) {
  await page.getByRole("button", { name: "Add account" }).first().click();
  await page.getByPlaceholder("e.g. Smith Family — Joint Brokerage").fill(name);
  await page.getByRole("button", { name: /^(Save|Add) account$/ }).last().click();
  await pause(page, 300);
}
/** Another page on the origin takes the workspace's Web Lock and keeps it until `release`. */
async function holdLock(ctx) {
  const H = await ctx.newPage();
  await H.goto(`${ORIGIN}/`);
  await H.evaluate((name) => new Promise((held) => navigator.locks.request(name, () => { held(); return new Promise((r) => (window.__release = r)); })), LOCK);
  return {
    pending: () => H.evaluate(async (name) => (await navigator.locks.query()).pending.filter((l) => l.name === name).length, LOCK),
    release: () => H.evaluate(() => window.__release()),
  };
}
async function backupFile(page) {
  const dl = page.waitForEvent("download");
  await page.getByRole("button", { name: /export|download/i }).first().click();
  const file = path.join(OUT, "..", "backup-fictional.json");
  await (await dl).saveAs(file);
  return file;
}
async function chooseBackup(page, file) {
  await page.locator('[data-testid="backup-file"]').setInputFiles(file);
  await page.locator('[data-testid="backup-preview"]').waitFor();
}
const errorsText = async (page) => ((await page.locator('[data-testid="backup-errors"]').count()) ? page.locator('[data-testid="backup-errors"]').innerText() : "");

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();
  const newCtx = () => browser.newContext({ viewport: { width: 1360, height: 900 }, deviceScaleFactor: 1, acceptDownloads: true });

  // 1. Overlapping saves. Both tabs add an account while the lock is held, so neither save has landed.
  {
    const ctx = await newCtx();
    const A = await open(ctx, "A");
    const B = await open(ctx, "B");
    const lock = await holdLock(ctx);
    await addAccount(A, "Fictional Okafor Joint (tab A)");
    await addAccount(B, "Fictional Okafor IRA (tab B)");
    const queued = await lock.pending();
    const before = await saved(A);
    check("both saves wait for the workspace's lock; nothing is written yet", queued >= 2 && !accountNames(before).some((n) => n.startsWith("Fictional Okafor")), { queued });
    await lock.release();
    await pause(A, 1500);
    const s = await saved(A);
    const bShows = await B.getByText("Fictional Okafor Joint (tab A)").count();
    const bStill = await B.getByText("Fictional Okafor IRA (tab B)").count();
    check("the first save lands; the overlapping one is not written over it", accountNames(s).includes("Fictional Okafor Joint (tab A)") && !accountNames(s).includes("Fictional Okafor IRA (tab B)"), accountNames(s).filter((n) => n.startsWith("Fictional")));
    check("tab B tells the advisor its change wasn't saved and shows the winning save", (await kindOf(B)) === "refused" && bShows > 0 && bStill === 0, { kind: await kindOf(B), text: (await notice(B).innerText().catch(() => "")).slice(0, 120) });
    check("tab A, whose save won, shows no alert", (await kindOf(A)) !== "refused", { kind: await kindOf(A) });
    await B.evaluate(() => window.scrollTo(0, 0));
    await shot(B, "01-overlapping-saves-tab-b-refused");
    await shot(A, "02-overlapping-saves-tab-a-won");
    await addAccount(B, "Fictional Okafor IRA (tab B)");
    await pause(B, 800);
    const again = await saved(A);
    check("made again in tab B, the change is saved on top of the winner", ["Fictional Okafor Joint (tab A)", "Fictional Okafor IRA (tab B)"].every((n) => accountNames(again).includes(n)));
    await ctx.close();
  }

  // 2. Restore over a newer-format save. The newer save is written where tab A hasn't heard of it yet.
  {
    const ctx = await newCtx();
    const A = await open(ctx, "A", "/settings", "Settings");
    const file = await backupFile(A);
    await chooseBackup(A, file);
    const newer = await A.evaluate((k) => {
      const v = JSON.parse(localStorage.getItem(k));
      v.version += 1;
      v.state.client.preferredName = "Saved by a newer version (fictional)";
      const text = JSON.stringify(v);
      localStorage.setItem(k, text);
      return text;
    }, KEY);
    await A.locator('[data-testid="backup-replace"]').click();
    await pause(A, 1200);
    const err = await errorsText(A);
    check("restore over a newer-format save is refused and says why", err.includes("A newer version of Stratovell saved this workspace in another tab, so the backup wasn't restored and that save was kept"), err.slice(0, 160));
    check("the newer-format save is kept, unchanged", (await savedText(A)) === newer);
    check("tab A says to reload", (await kindOf(A)) === "newer", { kind: await kindOf(A) });
    await A.evaluate(() => window.scrollTo(0, 0));
    await A.locator('[data-testid="backup-errors"]').scrollIntoViewIfNeeded();
    await shot(A, "03-restore-over-newer-format-refused");
    await ctx.close();
  }

  // 3. A restore waiting for the lock while another tab's save lands first.
  {
    const ctx = await newCtx();
    const A = await open(ctx, "A", "/settings", "Settings");
    const B = await open(ctx, "B");
    const file = await backupFile(A);
    await chooseBackup(A, file);
    const lock = await holdLock(ctx);
    await addAccount(B, "Fictional Okafor Trust (tab B)");
    await A.locator('[data-testid="backup-replace"]').click();
    const queued = await lock.pending();
    await lock.release();
    await pause(A, 1500);
    const s = await saved(A);
    const err = await errorsText(A);
    check("the restore and tab B's save overlap (both wait for the lock)", queued >= 2, { queued });
    check("the restore is refused and tells the advisor", err.includes("Another Stratovell tab saved changes after this tab last loaded them, so the backup wasn't restored and that save was kept"), err.slice(0, 160));
    check("tab B's winning save is kept", accountNames(s).includes("Fictional Okafor Trust (tab B)"));
    const replaces = await A.locator('[data-testid="backup-preview"]').innerText();
    check("the restore preview now describes the workspace a second attempt would replace", replaces.includes(`${s.state.accounts.length} accounts`), { accounts: s.state.accounts.length, preview: replaces.match(/REPLACES[\s\S]*?accounts/i)?.[0].replace(/\s+/g, " ") });
    await A.locator('[data-testid="backup-errors"]').scrollIntoViewIfNeeded();
    await shot(A, "04-restore-overlapping-save-refused");
    // The advisor restores again, now over the save this tab shows.
    await A.locator('[data-testid="backup-replace"]').click();
    await pause(A, 1200);
    const after = await saved(A);
    const msg = (await A.locator('[data-testid="backup-message"]').count()) ? await A.locator('[data-testid="backup-message"]').innerText() : "";
    check("restoring again replaces the workspace, as the advisor chose", msg.startsWith("Restored ") && !accountNames(after).includes("Fictional Okafor Trust (tab B)"), msg.slice(0, 120));
    await pause(B, 1200);
    check("tab B follows the restore", (await B.getByText("Fictional Okafor Trust (tab B)").count()) === 0 && (await kindOf(B)) !== null, { kind: await kindOf(B) });
    await A.locator('[data-testid="backup-message"]').scrollIntoViewIfNeeded();
    await shot(A, "05-restore-again-succeeds");
    await ctx.close();
  }

  // 4. The review of 38920cc: the preview is open when another tab saves. It refreshes, asks for a fresh confirmation,
  // and after the restore a reload shows exactly the restored workspace.
  {
    const ctx = await newCtx();
    const A = await open(ctx, "A", "/settings", "Settings");
    const B = await open(ctx, "B");
    const file = await backupFile(A);
    await chooseBackup(A, file);
    const replacesCount = async () => Number(/REPLACES THE CURRENT WORKSPACE[\s\S]*?(\d+) accounts/i.exec(await A.locator('[data-testid="backup-preview"]').innerText())?.[1]);
    const before = await replacesCount();
    check("no change note while the previewed workspace is the one shown", (await A.locator('[data-testid="backup-preview-changed"]').count()) === 0);
    await addAccount(B, "Fictional Okafor Trust (tab B)");
    await A.locator('[data-testid="backup-preview-changed"]').waitFor({ timeout: 5000 }).catch(() => {});
    const after = await replacesCount();
    const note = (await A.locator('[data-testid="backup-preview-changed"]').count()) ? await A.locator('[data-testid="backup-preview-changed"]').innerText() : "";
    check("another tab's save while the preview is open refreshes it and asks for confirmation again", /confirm again/.test(note) && after === before + 1, { before, after, note: note.slice(0, 90) });
    await A.locator('[data-testid="backup-preview"]').scrollIntoViewIfNeeded();
    await shot(A, "06-preview-refreshed-confirm-again");
    await A.locator('[data-testid="backup-replace"]').click();
    await A.locator('[data-testid="backup-message"]').waitFor({ timeout: 10000 }).catch(() => {});
    const msg = (await A.locator('[data-testid="backup-message"]').count()) ? await A.locator('[data-testid="backup-message"]').innerText() : "";
    const s = await saved(A);
    check("the fresh confirmation restores the backup", msg.startsWith("Restored ") && !accountNames(s).includes("Fictional Okafor Trust (tab B)"), msg.slice(0, 80));
    const shownBefore = await A.evaluate(() => document.body.innerText.match(/(\d+) accounts\s*(\d+) holdings/)?.slice(1).join("/"));
    await A.reload();
    await A.getByRole("heading", { name: "Settings" }).first().waitFor();
    await pause(A, 1000);
    const s2 = await saved(A);
    const shownAfter = await A.evaluate(() => document.body.innerText.match(/(\d+) accounts\s*(\d+) holdings/)?.slice(1).join("/"));
    check("after reload, the displayed workspace is the saved restored one", shownAfter === shownBefore && shownAfter === `${s2.state.accounts.length}/${s2.state.holdings.length}` && JSON.stringify(s2) === JSON.stringify(s), { shownBefore, shownAfter, saved: `${s2.state.accounts.length}/${s2.state.holdings.length}` });
    await shot(A, "07-after-reload-restored");
    await pause(B, 800);
    check("tab B follows the restore", (await B.getByText("Fictional Okafor Trust (tab B)").count()) === 0);
    await ctx.close();
  }

  await browser.close();
  fs.writeFileSync(path.join(OUT, "results.json"), JSON.stringify(results, null, 2));
  const failed = results.filter((r) => !r.pass).length;
  console.log(`${results.length - failed}/${results.length} passed`);
  process.exit(failed ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(2);
});
