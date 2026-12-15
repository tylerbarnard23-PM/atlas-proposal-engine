// PR 6b: an exploratory allocation decision on the Proposal screen, desktop and iPhone 13. Fictional workspace only
// (exploratory-workspace.json: the cash-and-caution household from tests/support/allocationFixture.ts, with one
// decision Claude marked incomplete and that includes an unverified fund); isolated *.localhost origin.
// Usage: node exploratory-accept.cjs <outDir> <origin>
//   e.g. node docs/evidence/complete-proposals-2026-12-14/exploratory-accept.cjs ./out http://explore.localhost:3218
const { chromium, devices } = require("playwright");
const fs = require("node:fs");
const path = require("node:path");
const [OUT, ORIGIN] = process.argv.slice(2);
const BACKUP = path.join(__dirname, "exploratory-workspace.json");
const results = [];
const check = (name, pass, detail = "") => {
  const d = typeof detail === "string" ? detail : JSON.stringify(detail);
  results.push(`${pass ? "PASS" : "FAIL"}  ${name}${d ? `: ${d}` : ""}`);
  console.log(results.at(-1));
};
const squash = (t) => String(t).replace(/\s+/g, " ").trim();

async function run(browser, phone) {
  const tag = phone ? " (phone)" : "";
  const ctx = await browser.newContext({ ...(phone ? devices["iPhone 13"] : { viewport: { width: 1360, height: 900 }, deviceScaleFactor: 2 }) });
  const page = await ctx.newPage();
  page.setDefaultTimeout(30000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e).split("\n")[0]));
  page.on("dialog", (d) => d.accept());
  await page.goto(`${ORIGIN}/clients`, { waitUntil: "networkidle" });
  await page.getByTestId("clients-restore-file").setInputFiles(BACKUP);
  await page.getByTestId("restore-confirm").click();
  await page.waitForURL((u) => u.pathname === "/dashboard");
  await page.goto(`${ORIGIN}/engagement/proposal?step=review`, { waitUntil: "networkidle" });
  const notes = page.getByTestId("rec-exploratory");
  await notes.first().waitFor();
  const count = await notes.count();
  const first = squash(await notes.first().innerText());
  check(`proposal${tag}: the strategy and its action each say exploratory, not approvable`, count >= 2 && /Exploratory, not approvable\./.test(first), `${count} notes`);
  check(`proposal${tag}: who marked it and why`, /Claude marked it incomplete: The client's pension income/.test(first) && /Stratovell couldn't evaluate .*isn't confirmed by the advisor yet/.test(first), first.slice(0, 400));
  const approve = page.getByRole("button", { name: /^Approve$/ });
  const disabled = await approve.evaluateAll((els) => els.map((e) => e.disabled));
  check(`proposal${tag}: Approve is disabled on every exploratory record`, disabled.length >= 2 && disabled.every(Boolean), disabled);
  const bulk = page.getByRole("button", { name: /Approve all eligible/ });
  const bulkText = (await bulk.count()) ? squash(await bulk.first().innerText()) : "(no bulk button)";
  check(`proposal${tag}: bulk approval counts no exploratory record`, !/\((\d+)\)/.test(bulkText) || /\(0\)/.test(bulkText) || (await bulk.first().isDisabled()), bulkText);
  await notes.first().scrollIntoViewIfNeeded();
  await page.evaluate(() => window.scrollBy(0, -120));
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(OUT, `${phone ? "phone" : "desktop"}-exploratory.png`), fullPage: false });
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check(`proposal${tag}: no horizontal overflow; no page errors`, over <= 0 && errors.length === 0, errors.slice(0, 2).join(" | "));
  await ctx.close();
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();
  try {
    await run(browser, false);
    await run(browser, true);
  } finally {
    await browser.close();
  }
  fs.writeFileSync(path.join(OUT, "exploratory-results.txt"), results.join("\n") + "\n");
  const failed = results.filter((r) => r.startsWith("FAIL")).length;
  console.log(`${results.length - failed} of ${results.length} passed`);
  process.exit(failed ? 1 : 0);
})();
