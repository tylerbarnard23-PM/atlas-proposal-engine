// #141 review: statements saved by released #139, restored from a backup without reimporting. Fresh browser contexts,
// fictional statements only. Usage: [SHARE=url] node onb-141-backup.cjs <evidenceDir> <outDir> <releasedOrigin> <previewOrigin>
//  A. On the released site (#139), each fictional statement is imported and a workspace backup exported: that file is
//     in #139's shape (the completeness without the currency reason; the reason on the saved reconciliation).
//  B. On the preview (SHARE opens it), each backup is restored into a fresh, empty browser: no reimport. The saved
//     Import incomplete notice (Accounts & Assets) and readiness (PDF Preview) name the currencies, after the restore,
//     after a reload, and after the preview's own backup is restored into another fresh browser. The stored completeness
//     isn't rewritten. A genuine no-total statement keeps the existing line (the fallback control).
const { chromium, devices } = require("playwright");
const fs = require("node:fs");
const path = require("node:path");
const [EVIDENCE, OUT, RELEASED, PREVIEW] = process.argv.slice(2);
const KEY = "atlas-proposal-engine";
const DAY = path.join(EVIDENCE, "statement-first-onboarding-2026-12-09");
const results = [];
const check = (name, pass, detail = "") => {
  const d = typeof detail === "string" ? detail : JSON.stringify(detail);
  results.push(`${pass ? "PASS" : "FAIL"}  ${name}${d ? `: ${d}` : ""}`);
  console.log(results.at(-1));
};
const squash = (t) => String(t).replace(/\s+/g, " ").trim();
const ADVICE = "or the total itself can't be used (none was found, or its currency is conflicting or not stated)";

const CASES = [
  {
    name: "USD and CAD totals",
    key: "conflict",
    file: path.join(DAY, "review-c692215", "pdfs", "okafor-sweep-short-usd-cad-rows-first-2026-12-05.pdf"),
    reason: "its account total is printed in different currencies (CAD and USD), so the import can't be checked against it and its completeness is unknown",
    problem: { kind: "conflict", currencies: ["CAD", "USD"] },
  },
  {
    name: "unlabelled totals over USD and CAD holdings",
    key: "unknown",
    file: path.join(DAY, "review-c692215", "pdfs", "okafor-sweep-mixed-unlabelled-rows-first-2026-12-05.pdf"),
    reason: "its account total doesn't state a currency and its holdings are in several currencies (CAD, USD), so the import can't be checked against it and its completeness is unknown",
    problem: { kind: "unknown", holdingCurrencies: ["CAD", "USD"] },
  },
  {
    name: "control: a statement with no total",
    key: "no-total",
    file: path.join(EVIDENCE, "import-total-explanations-2026-12-09", "pdfs", "okafor-sweep-no-total-2026-11-30.pdf"),
    reason: "no stated total to check the import against, so completeness is unknown",
    problem: undefined,
  },
];
const GENERIC = "no stated total to check the import against, so completeness is unknown";

async function context(browser, phone, share) {
  const ctx = await browser.newContext({ ...(phone ? devices["iPhone 13"] : { viewport: { width: 1360, height: 900 }, deviceScaleFactor: 2 }), acceptDownloads: true });
  const page = await ctx.newPage();
  page.setDefaultTimeout(30000);
  page.on("dialog", (d) => d.dismiss());
  if (share) await page.goto(share, { waitUntil: "load" });
  return { ctx, page };
}
const saved = (page) => page.evaluate((k) => { const v = localStorage.getItem(k); return v ? JSON.parse(v).state : null; }, KEY);
const shot = (page, name, full = false) => page.screenshot({ path: path.join(OUT, `${name}.png`), fullPage: full });

async function savedLines(page, origin) {
  await page.goto(`${origin}/accounts-assets`, { waitUntil: "networkidle" });
  const notice = squash(await page.getByRole("alert").filter({ hasText: "Import incomplete:" }).first().innerText());
  await page.goto(`${origin}/pdf-preview`, { waitUntil: "networkidle" });
  await page.getByText("Imported documents fully accounted for", { exact: true }).first().waitFor();
  const readiness = squash(await page.getByText("Imported documents fully accounted for", { exact: true }).first().locator("xpath=ancestor::li[1]").innerText());
  return { notice, readiness };
}
async function exportBackup(page, origin, to) {
  await page.goto(`${origin}/settings`, { waitUntil: "networkidle" });
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Export workspace backup" }).click()]);
  await download.saveAs(to);
}
async function restore(page, origin, file, fileName) {
  await page.goto(`${origin}/settings`, { waitUntil: "networkidle" });
  await page.getByTestId("backup-file").setInputFiles(file);
  await page.getByTestId("backup-preview").waitFor();
  await page.getByTestId("backup-replace").click();
  await page.waitForFunction(([k, f]) => (JSON.parse(localStorage.getItem(k) ?? "{}")?.state?.sourceDocuments ?? []).some((d) => d.fileName === f), [KEY, fileName]);
  await page.reload({ waitUntil: "networkidle" });
}

// A. The released site makes the backups.
async function released(browser, c) {
  const { ctx, page } = await context(browser, false);
  await page.goto(`${RELEASED}/`, { waitUntil: "networkidle" });
  await page.waitForFunction(() => document.querySelector('[data-testid="landing-actions"]')?.getAttribute("data-visitor") === "new");
  await page.getByTestId("upload-statements").click();
  await page.waitForURL((u) => u.pathname === "/onboarding");
  await page.getByTestId("household-name").fill("Okafor Household");
  await page.getByTestId("client-name").fill("Daniel & Priya Okafor (fictional)");
  await page.getByTestId("statement-file").setInputFiles(c.file);
  await page.getByTestId("statement-review").waitFor();
  await page.getByTestId("commit-statement").click();
  await page.getByTestId("statement-added").waitFor();
  const fileName = path.basename(c.file);
  const lines = await savedLines(page, RELEASED);
  check(`released #139, ${c.name}: saved, it says "no stated total"`, lines.readiness.includes(`${fileName}: ${GENERIC}`), lines.readiness);
  const to = path.join(OUT, "backups-139", `backup-139-${c.key}.json`);
  await exportBackup(page, RELEASED, to);
  const doc = JSON.parse(fs.readFileSync(to, "utf8")).engagement.sourceDocuments.find((d) => d.fileName === fileName);
  check(
    `released #139, ${c.name}: the backup is in #139's shape (completeness ${JSON.stringify(doc.importCompleteness)}, reconciliation reason ${JSON.stringify(doc.extraction?.reconciliation?.currencyProblem ?? null)})`,
    doc.importCompleteness.status === "unknown" &&
      doc.importCompleteness.reason === "no_stated_total" &&
      !("currencyProblem" in doc.importCompleteness) &&
      JSON.stringify(doc.extraction?.reconciliation?.currencyProblem) === JSON.stringify(c.problem)
  );
  await ctx.close();
  return { backup: to, fileName, stored: doc.importCompleteness };
}

// B. The preview restores them without reimporting.
async function preview(browser, c, made, phone) {
  const p = phone ? "phone-" : "";
  const tag = phone ? " (phone)" : "";
  const line = `${made.fileName}: ${c.reason}`;
  const ok = (l) =>
    l.notice.includes(`Import incomplete: ${line}.`) && l.readiness.includes(line) && l.readiness.includes(ADVICE) && (c.problem ? !l.notice.includes(GENERIC) && !l.readiness.includes(GENERIC) : true);
  const kept = async (page) => {
    const doc = (await saved(page)).sourceDocuments.find((d) => d.fileName === made.fileName);
    return JSON.stringify(doc.importCompleteness) === JSON.stringify(made.stored) && JSON.stringify(doc.extraction?.reconciliation?.currencyProblem) === JSON.stringify(c.problem);
  };
  const { ctx, page } = await context(browser, phone, process.env.SHARE);
  await restore(page, PREVIEW, made.backup, made.fileName);
  const first = await savedLines(page, PREVIEW);
  check(`preview${tag}, ${c.name}: the #139 backup restored without reimporting: Import incomplete and readiness ${c.problem ? "name the currencies" : "keep the existing line"}`, ok(first), first);
  check(`preview${tag}, ${c.name}: the stored completeness isn't rewritten; the saved reason stays on its reconciliation`, await kept(page));
  await page.goto(`${PREVIEW}/accounts-assets`, { waitUntil: "networkidle" });
  await shot(page, `${p}81-restored-139-${c.key}-accounts`);
  await page.goto(`${PREVIEW}/pdf-preview`, { waitUntil: "networkidle" });
  await page.getByText("Imported documents fully accounted for", { exact: true }).first().scrollIntoViewIfNeeded();
  await shot(page, `${p}81-restored-139-${c.key}-readiness`);
  await page.reload({ waitUntil: "networkidle" });
  const after = await savedLines(page, PREVIEW);
  check(`preview${tag}, ${c.name}: after a reload, the same`, ok(after) && JSON.stringify(after) === JSON.stringify(first) && (await kept(page)), after.notice);
  // The preview's own backup of it, restored into another fresh browser.
  const again = path.join(OUT, `again-${p}${c.key}.json`);
  await exportBackup(page, PREVIEW, again);
  const fresh = await context(browser, phone, process.env.SHARE);
  await restore(fresh.page, PREVIEW, again, made.fileName);
  const restored = await savedLines(fresh.page, PREVIEW);
  check(`preview${tag}, ${c.name}: its backup restored into another fresh browser, the same`, ok(restored) && JSON.stringify(restored) === JSON.stringify(first) && (await kept(fresh.page)), restored.notice);
  await fresh.ctx.close();
  fs.rmSync(again, { force: true });
  await ctx.close();
}

(async () => {
  fs.mkdirSync(path.join(OUT, "backups-139"), { recursive: true });
  const browser = await chromium.launch();
  try {
    for (const c of CASES) {
      const made = await released(browser, c);
      for (const phone of [false, true]) await preview(browser, c, made, phone);
    }
  } catch (e) {
    check("script", false, String(e).split("\n")[0]);
  } finally {
    await browser.close();
  }
  const passed = results.filter((r) => r.startsWith("PASS")).length;
  fs.writeFileSync(path.join(OUT, "results-141-backup.txt"), [`Released: ${RELEASED}`, `Preview: ${PREVIEW}`, `${passed}/${results.length} passed`, ...results].join("\n") + "\n");
  console.log(`${passed}/${results.length} passed`);
  process.exit(passed === results.length ? 0 : 1);
})();
