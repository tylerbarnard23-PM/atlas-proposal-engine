// PR 5 (spec 4.2): the capacity facts beside the capacity assessment, on desktop and iPhone 13. Fictional Okafor
// household only (the v11 backup from the PR 2 evidence); isolated *.localhost origin.
// Usage: node capacity-accept.cjs <outDir> <origin>
//   e.g. node docs/evidence/mcp-share-2026-12-14/capacity-accept.cjs ./out http://okafor-cap.localhost:3217
const { chromium, devices } = require("playwright");
const fs = require("node:fs");
const path = require("node:path");
const [OUT, ORIGIN] = process.argv.slice(2);
const BACKUP = path.join(__dirname, "..", "discovery-screens-2026-12-14", "okafor-existing-client-v11.json");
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
  await page.goto(`${ORIGIN}/clients`, { waitUntil: "networkidle" });
  await page.getByTestId("clients-restore-file").setInputFiles(BACKUP);
  await page.getByTestId("restore-confirm").click();
  await page.waitForURL((u) => u.pathname === "/dashboard");
  await page.goto(`${ORIGIN}/engagement/client/goals`, { waitUntil: "networkidle" });
  await page.locator("#client-discovery").waitFor();
  const panel = page.locator('section[data-question="lossAbility"] [data-testid="capacity-facts"]');
  await panel.waitFor();
  const text = squash(await panel.innerText());
  const facts = await panel.locator("[data-fact]").evaluateAll((els) => els.map((e) => [e.getAttribute("data-fact"), e.getAttribute("data-calculated")]));
  check(`capacity${tag}: seven facts beside the capacity assessment, calculated not scored`, facts.length === 7 && /calculated, not scored/.test(text), facts);
  // The v11 backup predates some discovery answers: a fact without its input says which answer is missing.
  check(`capacity${tag}: a fact missing an input says which, never zero`, /Can't calculate: [A-Z][^.]* not recorded\./.test(text) && !/0\.0 months/.test(text), text.slice(0, 400));
  check(`capacity${tag}: a recorded answer gives a figure with its formula`, facts.some(([id, c]) => id === "money_needed_3y" && c === "true") && /Planned withdrawals due within 3 years ÷ investable assets in scope/.test(text), text.slice(0, 300));
  await page.evaluate(() => document.querySelector('section[data-question="lossAbility"]')?.scrollIntoView({ block: "start" }));
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(OUT, `${phone ? "phone" : "desktop"}-capacity-facts.png`), fullPage: false });
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check(`capacity${tag}: no horizontal overflow; no page errors`, over <= 0 && errors.length === 0, errors.slice(0, 2).join(" | "));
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
  fs.writeFileSync(path.join(OUT, "capacity-results.txt"), results.join("\n") + "\n");
  const failed = results.filter((r) => r.startsWith("FAIL")).length;
  console.log(`${results.length - failed} of ${results.length} passed`);
  process.exit(failed ? 1 : 0);
})();
