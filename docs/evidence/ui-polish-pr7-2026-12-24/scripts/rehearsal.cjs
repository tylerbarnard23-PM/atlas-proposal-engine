// UI polish PR 7 backup rehearsal across the build before PR 7 ("old") and PR 7's build ("new"), desktop.
// Fictional data only; every step uses its own *.localhost origin in a new browser context.
//   1. A backup made on the old build restores on the new build as it does today.
//   2. A named backup made on the new build restores its name on the new build.
//   3. An unnamed backup made on the new build restores on the old build.
//   4. A named backup made on the new build is refused by the old build, which changes nothing.
// usage: node rehearsal.cjs <oldPort> <newPort> <statementsDir> <outDir>
const { chromium } = require("playwright");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const [OLD, NEW, INPUT, DIR] = process.argv.slice(2);
const LABEL = "Okafor review 2027";
const HOUSEHOLD = "Okafor Household (fictional)";
const R = { cases: [], checks: [], errors: [] };
const check = (id, pass, detail) => { R.checks.push({ id, pass, detail }); console.log(`[rehearsal] ${pass ? "PASS" : "FAIL"} ${id} ${JSON.stringify(detail ?? {}).slice(0, 300)}`); };
let n = 0;
const origin = (port, s) => `http://pr7-rehearsal-${s}-${++n}.localhost:${port}`;

async function context(browser) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  ctx.on("page", (p) => {
    p.on("console", (m) => m.type() === "error" && R.errors.push(m.text().slice(0, 300)));
    p.on("pageerror", (e) => R.errors.push(String(e.message).slice(0, 300)));
  });
  return ctx;
}

const listText = async (page) => (await page.locator("main").innerText()).replace(/\s+/g, " ");

// Import the fictional brokerage statement as a new client, optionally rename it, and download its backup.
async function makeBackup(browser, port, name, renameTo) {
  const ctx = await context(browser);
  const page = await ctx.newPage();
  const o = origin(port, `make-${name}`);
  await page.goto(o + "/clients", { waitUntil: "networkidle" });
  await page.waitForTimeout(800);
  await page.click("[data-testid=clients-upload]");
  await page.waitForURL(/onboarding/);
  await page.waitForTimeout(800);
  await page.fill("[data-testid=household-name]", HOUSEHOLD);
  await page.fill("[data-testid=client-name]", "Daniel & Priya Okafor (fictional)");
  await page.setInputFiles("[data-testid=statement-file]", path.join(INPUT, "okafor-brokerage.pdf"));
  await page.waitForSelector("[data-testid=commit-statement]", { timeout: 20000 });
  await page.click("[data-testid=confirm-statement-values]");
  await page.click("[data-testid=commit-statement]");
  await page.waitForTimeout(1200);
  await page.goto(o + "/clients", { waitUntil: "networkidle" });
  await page.waitForTimeout(800);
  const menu = async () => { await page.locator("[data-testid=client-menu]:visible").first().click(); await page.waitForTimeout(200); };
  if (renameTo) {
    await menu();
    await page.locator("[data-testid=client-rename]:visible").click();
    await page.fill("[data-testid=rename-input]", renameTo);
    await page.click("[data-testid=rename-save]");
    await page.waitForTimeout(600);
  }
  await menu();
  const [dl] = await Promise.all([page.waitForEvent("download"), page.locator("[data-testid=client-backup]:visible").click()]);
  const file = path.join(os.tmpdir(), `pr7-rehearsal-${name}.json`);
  await dl.saveAs(file);
  const json = JSON.parse(fs.readFileSync(file, "utf8"));
  await ctx.close();
  return { file, keys: Object.keys(json), listName: json.listName ?? null, format: json.format, workspaceVersion: json.workspaceVersion };
}

// Restore a backup as a new client on an empty origin and read what the client list then shows.
async function restore(browser, port, name, file) {
  const ctx = await context(browser);
  const page = await ctx.newPage();
  const o = origin(port, `restore-${name}`);
  await page.goto(o + "/clients", { waitUntil: "networkidle" });
  await page.waitForTimeout(800);
  const before = await listText(page);
  await page.setInputFiles("[data-testid=clients-restore-file]", file);
  await page.waitForTimeout(1500);
  const confirm = page.locator("[data-testid=restore-confirm]");
  const offered = (await confirm.count()) > 0 && (await confirm.isEnabled().catch(() => false));
  const dialog = (await page.locator("[data-testid=restore-dialog]").innerText().catch(() => "")).replace(/\s+/g, " ");
  let after = before;
  if (offered) {
    await confirm.click();
    await page.waitForTimeout(1500);
    await page.goto(o + "/clients", { waitUntil: "networkidle" });
    await page.waitForTimeout(800);
    after = await listText(page);
  } else {
    await page.screenshot({ path: path.join(DIR, "shots", `rehearsal-${name}.png`) });
    await page.keyboard.press("Escape").catch(() => {});
    await page.waitForTimeout(400);
    await page.goto(o + "/clients", { waitUntil: "networkidle" });
    await page.waitForTimeout(800);
    after = await listText(page);
  }
  await ctx.close();
  return { offered, dialog: dialog.slice(0, 400), listHasLabel: after.includes(LABEL), listHasHousehold: after.includes(HOUSEHOLD), unchanged: after === before };
}

(async () => {
  const browser = await chromium.launch();
  try {
    const oldNamed = await makeBackup(browser, OLD, "old-named", LABEL);
    const newNamed = await makeBackup(browser, NEW, "new-named", LABEL);
    const newUnnamed = await makeBackup(browser, NEW, "new-unnamed", null);
    R.backups = { oldNamed, newNamed, newUnnamed };
    check("old build writes no list name", oldNamed.listName === null, { keys: oldNamed.keys });
    check("new build writes the list name when there is one", newNamed.listName === LABEL, { keys: newNamed.keys });
    check("new build writes no list name when there is none", newUnnamed.listName === null, { keys: newUnnamed.keys });
    check("all three keep the format and version", [oldNamed, newNamed, newUnnamed].every((b) => b.format === "atlas-workspace-backup" && b.workspaceVersion === 13), {});

    const c1 = await restore(browser, NEW, "1-old-on-new", oldNamed.file);
    R.cases.push({ case: "1 old backup on the new build", ...c1 });
    check("1 an old backup restores on the new build as today", c1.offered && c1.listHasHousehold && !c1.listHasLabel, c1);
    const c2 = await restore(browser, NEW, "2-new-named-on-new", newNamed.file);
    R.cases.push({ case: "2 named new backup on the new build", ...c2 });
    check("2 a named new backup restores its name on the new build", c2.offered && c2.listHasLabel, c2);
    const c3 = await restore(browser, OLD, "3-new-unnamed-on-old", newUnnamed.file);
    R.cases.push({ case: "3 unnamed new backup on the old build", ...c3 });
    check("3 an unnamed new backup restores on the old build", c3.offered && c3.listHasHousehold, c3);
    const c4 = await restore(browser, OLD, "4-new-named-on-old", newNamed.file);
    R.cases.push({ case: "4 named new backup on the old build", ...c4 });
    check("4 the old build refuses a named new backup and changes nothing", !c4.offered && c4.unchanged, c4);
    for (const b of [oldNamed, newNamed, newUnnamed]) fs.rmSync(b.file, { force: true });
  } catch (err) {
    R.errors.push(`script: ${String(err && err.stack ? err.stack : err).slice(0, 600)}`);
    console.log(err);
  }
  await browser.close();
  R.passed = R.checks.filter((c) => c.pass).length;
  R.total = R.checks.length;
  fs.writeFileSync(path.join(DIR, "pr7-rehearsal.json"), JSON.stringify(R, null, 2));
  console.log(`[rehearsal] ${R.passed}/${R.total} checks passed; ${R.errors.length} console or script errors`);
})();
