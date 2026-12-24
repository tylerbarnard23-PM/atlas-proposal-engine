// UI polish PR 7 acceptance (8h; backlog 3 and 4), run on the build before PR 7 and on PR 7's build, desktop and phone.
// Fictional data only, each run on its own *.localhost origin (a new browser context, so no saved workspace is touched).
//   A. Landing page before it has loaded: the page's scripts are held back, so it never finishes loading. Each first
//      action is tapped; it acts if the address changes to a page that handles the request.
//   B. Statement review table: the fictional Okafor brokerage statement, measured (columns, width, row height).
//   C. Client-list name through a backup: rename the client, download its backup, delete the client, restore the
//      backup as a new client, then rename again and restore the same backup over it.
//   D. Phone fit (recorded by PRs 3 and 5), in the fictional sample: how much of the PDF preview's page width is
//      visible in its frame, and whether the questionnaire's view switch fits the screen.
// usage: node pr7.cjs <before|after> <desktop|phone> <port> <statementsDir> <outDir>
const { chromium, devices } = require("playwright");
const fs = require("node:fs");
const path = require("node:path");

const TAG = process.argv[2] === "after" ? "after" : "before";
const VP = process.argv[3] === "phone" ? "phone" : "desktop";
const PORT = process.argv[4];
const INPUT = process.argv[5];
const DIR = process.argv[6] || __dirname;
const SHOTS = path.join(DIR, "shots");
fs.mkdirSync(SHOTS, { recursive: true });
const host = (s) => `http://pr7-${TAG}-${VP}-${s}.localhost:${PORT}`;
const ctxOpts = VP === "phone" ? { ...devices["iPhone 13"] } : { viewport: { width: 1440, height: 900 } };
const LABEL = "Okafor review 2027";
const LABEL2 = "Okafor (renamed after the backup)";

const M = { tag: TAG, viewport: VP, landing: [], table: null, backup: {}, checks: [], errors: [], notes: [] };
const check = (id, pass, detail) => { M.checks.push({ id, pass, detail }); console.log(`[${TAG}/${VP}] ${pass ? "PASS" : "FAIL"} ${id} ${JSON.stringify(detail ?? {}).slice(0, 300)}`); };
const note = (t) => { M.notes.push(t); console.log(`[${TAG}/${VP}] ${t}`); };
const shot = (page, name, loc) => (loc ?? page).screenshot({ path: path.join(SHOTS, `${TAG}-${VP}-${name}.png`) });

async function context(browser) {
  const ctx = await browser.newContext(ctxOpts);
  ctx.on("page", (p) => {
    p.on("console", (m) => m.type() === "error" && M.errors.push(m.text().slice(0, 300)));
    p.on("pageerror", (e) => M.errors.push(String(e.message).slice(0, 300)));
  });
  return ctx;
}

async function landing(browser) {
  for (const id of ["upload-statements", "enter-manually", "try-sample"]) {
    const ctx = await context(browser);
    // The landing page's scripts never arrive, so the page stays as the server sent it: a tap before it has loaded.
    await ctx.route("**/_next/static/chunks/**", (r) => r.abort());
    const page = await ctx.newPage();
    const origin = host(`landing-${id}`);
    await page.goto(origin + "/", { waitUntil: "load" });
    const el = page.locator(`[data-testid=${id}]`);
    const tagName = await el.evaluate((n) => n.tagName.toLowerCase());
    const href = await el.getAttribute("href");
    if (VP === "phone") await el.tap();
    else await el.click();
    await page.waitForTimeout(1500);
    const url = new URL(page.url());
    const acted = url.pathname !== "/" || url.search !== "";
    const heading = acted ? ((await page.locator("h1").first().textContent({ timeout: 3000 }).catch(() => null)) ?? "").trim() : null;
    const row = { id, element: tagName, href, acted, landedOn: acted ? url.pathname + url.search : null, heading };
    M.landing.push(row);
    check(`landing-${id}-acts-before-load`, acted, row);
    if (id === "upload-statements") await shot(page, "A-landing-after-early-tap");
    await ctx.close();
  }
}

async function measureTable(page) {
  return page.evaluate(() => {
    const t = document.querySelector("[data-testid=import-review-account]")?.closest("table");
    if (!t) return null;
    const box = t.parentElement;
    const rows = [...t.querySelectorAll("tbody tr:not([data-testid=import-review-account])")];
    const heights = rows.map((r) => r.getBoundingClientRect().height);
    return {
      columns: t.querySelectorAll("thead th").length,
      headers: [...t.querySelectorAll("thead th")].map((th) => th.textContent.trim()),
      tableWidth: Math.round(t.scrollWidth),
      visibleWidth: Math.round(box.clientWidth),
      overflowsBy: Math.max(0, Math.round(t.scrollWidth - box.clientWidth)),
      tableHeight: Math.round(t.getBoundingClientRect().height),
      rows: rows.length,
      avgRowHeight: Math.round((heights.reduce((a, b) => a + b, 0) / Math.max(1, heights.length)) * 10) / 10,
      pageOverflow: Math.max(0, document.documentElement.scrollWidth - window.innerWidth),
    };
  });
}

async function importAndBackup(browser) {
  const ctx = await context(browser);
  const page = await ctx.newPage();
  const origin = host("journey");
  await page.goto(origin + "/clients", { waitUntil: "networkidle" });
  await page.waitForTimeout(800);
  await page.click("[data-testid=clients-upload]");
  await page.waitForURL(/onboarding/);
  await page.waitForTimeout(800);
  await page.fill("[data-testid=household-name]", "Okafor Household (fictional)");
  await page.fill("[data-testid=client-name]", "Daniel & Priya Okafor (fictional)");
  for (const [i, f] of ["okafor-brokerage.pdf", "okafor-ira.pdf"].entries()) {
    if (i > 0) await page.click("[data-testid=add-another-statement]");
    await page.setInputFiles("[data-testid=statement-file]", path.join(INPUT, f));
    await page.waitForSelector("[data-testid=commit-statement]", { timeout: 20000 });
    if (i === 0) {
      await page.waitForTimeout(400);
      M.table = await measureTable(page);
      note(`table: ${JSON.stringify(M.table)}`);
      const t = page.locator("[data-testid=import-review-account]").first().locator("xpath=ancestor::table/..");
      await t.scrollIntoViewIfNeeded();
      await shot(page, "B-statement-table", t);
      await shot(page, "B-statement-screen");
      check("table-page-fits-width", M.table && M.table.pageOverflow <= 1, { pageOverflow: M.table?.pageOverflow });
    }
    await page.click("[data-testid=confirm-statement-values]");
    await page.click("[data-testid=commit-statement]");
    await page.waitForTimeout(1200);
  }
  await page.click("[data-testid=continue-to-goals]");
  await page.waitForURL(/onboarding\/goals/);
  await page.waitForTimeout(800);

  const menu = async () => {
    await page.locator("[data-testid=client-menu]:visible").first().click();
    await page.waitForTimeout(200);
  };
  const rowName = async () => ((await page.locator("[data-testid=client-row]:visible, [data-testid=client-card]:visible").first().innerText().catch(() => "")) ?? "").split("\n")[0].trim();
  const listText = async () => (await page.locator("main").innerText()).replace(/\s+/g, " ");
  const rename = async (to) => {
    await menu();
    await page.locator("[data-testid=client-rename]:visible").click();
    await page.fill("[data-testid=rename-input]", to);
    await page.click("[data-testid=rename-save]");
    await page.waitForTimeout(600);
  };

  await page.goto(origin + "/clients", { waitUntil: "networkidle" });
  await page.waitForTimeout(800);
  await rename(LABEL);
  check("renamed-in-list", (await listText()).includes(LABEL), { row: await rowName() });
  await menu();
  const [dl] = await Promise.all([page.waitForEvent("download"), page.locator("[data-testid=client-backup]:visible").click()]);
  const tmp = path.join(require("node:os").tmpdir(), `pr7-${TAG}-${VP}-backup.json`);
  await dl.saveAs(tmp);
  const backup = JSON.parse(fs.readFileSync(tmp, "utf8"));
  M.backup.format = backup.format;
  M.backup.workspaceVersion = backup.workspaceVersion;
  M.backup.topLevelKeys = Object.keys(backup);
  M.backup.carriesLabel = JSON.stringify(backup).includes(LABEL);
  note(`backup keys: ${M.backup.topLevelKeys.join(", ")}; carries the list name: ${M.backup.carriesLabel}`);
  check("backup-format-unchanged", backup.format === "atlas-workspace-backup" && backup.workspaceVersion === 13, { format: backup.format, v: backup.workspaceVersion });

  // Delete, then restore as a new client.
  await menu();
  await page.locator("[data-testid=client-delete]:visible").click();
  await page.fill("[data-testid=delete-confirm]", LABEL);
  await page.click("[data-testid=delete-confirm-button]");
  await page.waitForTimeout(1000);
  await page.setInputFiles("[data-testid=clients-restore-file]", tmp);
  await page.waitForSelector("[data-testid=restore-confirm]", { timeout: 10000 });
  M.backup.newPreview = (await page.locator("[data-testid=restore-dialog]").innerText()).replace(/\s+/g, " ");
  await shot(page, "C-restore-new-preview");
  await page.click("[data-testid=restore-confirm]");
  await page.waitForTimeout(1500);
  // A restore opens the restored client; the list is read from the clients page.
  await page.goto(origin + "/clients", { waitUntil: "networkidle" });
  await page.waitForTimeout(800);
  const afterNew = await listText();
  M.backup.nameAfterNewRestore = await rowName();
  check("restore-new-keeps-list-name", afterNew.includes(LABEL), { row: M.backup.nameAfterNewRestore });
  await shot(page, "C-list-after-restore-new");

  // Rename again, then restore the same backup over this client.
  await rename(LABEL2);
  await page.setInputFiles("[data-testid=clients-restore-file]", tmp);
  await page.waitForSelector("[data-testid=restore-confirm]", { timeout: 10000 });
  M.backup.replacePreview = (await page.locator("[data-testid=restore-dialog]").innerText()).replace(/\s+/g, " ");
  await shot(page, "C-restore-replace-preview");
  await page.click("[data-testid=restore-confirm]");
  await page.waitForTimeout(1500);
  // A restore opens the restored client; the list is read from the clients page.
  await page.goto(origin + "/clients", { waitUntil: "networkidle" });
  await page.waitForTimeout(800);
  const afterReplace = await listText();
  M.backup.nameAfterReplace = await rowName();
  check("restore-replace-applies-backup-name", afterReplace.includes(LABEL) && !afterReplace.includes(LABEL2), { row: M.backup.nameAfterReplace });
  check("list-page-fits-width", (await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)) <= 1, {});
  fs.rmSync(tmp, { force: true });
  await ctx.close();
}

async function phoneFit(browser) {
  const ctx = await context(browser);
  const page = await ctx.newPage();
  const origin = host("fit");
  await page.goto(origin + "/", { waitUntil: "networkidle" });
  await page.click("[data-testid=try-sample]");
  if (page.url().includes("/sample/open")) await page.getByRole("button", { name: /open the sample/i }).click();
  await page.waitForURL(/engagement\/proposal/, { timeout: 30000 });
  await page.waitForTimeout(1500);

  await page.goto(origin + "/pdf-preview", { waitUntil: "networkidle" });
  await page.waitForFunction(() => document.querySelector("iframe[title='PDF Preview']")?.contentDocument?.querySelector(".pdf-page, .pdf-cover"), null, { timeout: 30000 });
  await page.waitForTimeout(800);
  const pdf = await page.evaluate(() => {
    const f = document.querySelector("iframe[title='PDF Preview']");
    const box = f.getBoundingClientRect();
    const frame = f.parentElement.getBoundingClientRect();
    const scale = box.width / f.offsetWidth;
    const docWidth = f.contentDocument.documentElement.scrollWidth;
    return { frameWidth: Math.round(frame.width), iframeLayoutWidth: f.offsetWidth, scale: Math.round(scale * 1000) / 1000, docWidth, visibleShare: Math.round(Math.min(1, frame.width / (docWidth * scale)) * 1000) / 1000, pageOverflow: document.documentElement.scrollWidth - window.innerWidth };
  });
  M.pdfPreview = pdf;
  check("D1 the PDF preview shows the page's full width", pdf.visibleShare >= 0.99 && pdf.pageOverflow <= 0, pdf);
  await page.locator("[data-testid=pdf-preview-frame], iframe[title='PDF Preview']").first().evaluate((el) => window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 80));
  await page.waitForTimeout(400);
  await shot(page, "D-pdf-preview");

  await page.goto(origin + "/client-objectives", { waitUntil: "networkidle" });
  await page.waitForTimeout(1200);
  const sw = page.locator("[role=group][aria-label='Questionnaire view']").first();
  if (await sw.count()) {
    await sw.scrollIntoViewIfNeeded();
    const fit = await sw.evaluate((g) => {
      const card = g.closest("[class*=rounded]")?.parentElement?.closest("section, article, [class*=Card], [class*=card], main") ?? document.body;
      const r = g.getBoundingClientRect();
      const buttons = [...g.querySelectorAll("button")].map((b) => { const br = b.getBoundingClientRect(); return { text: b.textContent.trim(), right: Math.round(br.right), height: Math.round(br.height), clipped: b.scrollWidth > b.clientWidth + 1 }; });
      return { viewport: window.innerWidth, left: Math.round(r.left), right: Math.round(r.right), cardRight: Math.round(card.getBoundingClientRect().right), buttons };
    });
    M.viewSwitch = fit;
    check("D2 the questionnaire's view switch fits inside its card", fit.right <= fit.cardRight && fit.buttons.every((b) => b.right <= fit.cardRight && !b.clipped), fit);
    await sw.evaluate((el) => window.scrollTo(0, el.closest("#client-discovery").getBoundingClientRect().top + window.scrollY - 80));
    await page.waitForTimeout(400);
    await shot(page, "D-view-switch");
  } else note("D2 the questionnaire's view switch isn't on /client-objectives");
  await ctx.close();
}

(async () => {
  const browser = await chromium.launch();
  try {
    await landing(browser);
    await importAndBackup(browser);
    await phoneFit(browser);
  } catch (err) {
    M.errors.push(`script: ${String(err && err.stack ? err.stack : err).slice(0, 600)}`);
    console.log(err);
  }
  await browser.close();
  M.passed = M.checks.filter((c) => c.pass).length;
  M.total = M.checks.length;
  fs.writeFileSync(path.join(DIR, `pr7-${TAG}-${VP}.json`), JSON.stringify(M, null, 2));
  console.log(`[${TAG}/${VP}] ${M.passed}/${M.total} checks passed; ${M.errors.length} console or script errors`);
})();
