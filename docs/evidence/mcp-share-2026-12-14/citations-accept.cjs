// PR 5c: the allocation card's citations on desktop and iPhone 13, through the hosted app with the labelled test
// provider (no model, no Anthropic request). Fictional data only: the cash-and-caution workspace from
// tests/support/allocationFixture.ts; isolated *.localhost origin; in-memory browser profiles.
// Usage: node citations-accept.cjs <folder holding workspace.json> <origin>
//   e.g. node docs/evidence/mcp-share-2026-12-14/citations-accept.cjs ./out http://cite.localhost:3976
const { chromium, devices } = require("playwright");
const fs = require("node:fs");
const path = require("node:path");
const [OUT, ORIGIN] = process.argv.slice(2);
const WORKSPACE = fs.readFileSync(path.join(OUT, "workspace.json"), "utf8");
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
  await ctx.addInitScript((ws) => {
    if (!sessionStorage.getItem("seeded")) {
      localStorage.setItem("atlas-proposal-engine", ws);
      sessionStorage.setItem("seeded", "1");
    }
  }, WORKSPACE);
  const page = await ctx.newPage();
  page.setDefaultTimeout(30000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e).split("\n")[0]));
  // Dev sign-in (local *.localhost only) and a session with a confirmed allowance, in Settings; then Proposal.
  await page.goto(`${ORIGIN}/settings`, { waitUntil: "networkidle" });
  await page.getByTestId("hosted-dev-login").fill(`fictional-advisor-${phone ? "p" : "d"}-${Date.now().toString(36)}`);
  await page.getByTestId("hosted-dev-signin").click();
  await page.getByTestId("hosted-allowance-confirm").check();
  await page.getByTestId("hosted-start-session").click();
  await page.getByTestId("hosted-session").waitFor();
  await page.goto(`${ORIGIN}/engagement/proposal`, { waitUntil: "networkidle" });
  await page.locator('[data-testid="proposal-primary"]:enabled').click();
  const card = page.getByTestId("allocation-proposal");
  await card.waitFor({ timeout: 60000 });
  check(`card${tag}: a proposed mix from the labelled test provider`, (await card.getAttribute("data-outcome")) === "propose" && /test provider's scripted example \(not a model\)/.test(squash(await card.innerText())));
  const blocks = page.getByTestId("allocation-group-citations");
  const n = await blocks.count();
  check(`card${tag}: every funded group shows what it rests on`, n === (await page.getByTestId("allocation-group").count()) && n > 0, `${n} groups`);
  const all = squash(await card.innerText());
  check(`card${tag}: the cash group rests on the recorded liquidity answer, by its name`, /Rests on\s*Liquidity needs/.test(squash(await blocks.nth(0).innerText())), squash(await blocks.nth(0).innerText()));
  if (n > 1) check(`card${tag}: the shift group rests on willingness and serves the objective`, /Rests on\s*Willingness to accept losses\s*Serves\s*Objectives/.test(squash(await blocks.nth(1).innerText())), squash(await blocks.nth(1).innerText()));
  check(`card${tag}: no refs or hashes in the default view`, !/\b(client|risk|holding|account|gap)\.[A-Za-z]/.test(all) && !/@[0-9a-f]{8}\b/.test(all));
  check(`card${tag}: nothing cited has changed`, (await page.getByTestId("cited-fact-changed").count()) === 0);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check(`card${tag}: no horizontal overflow`, overflow <= 0, `${overflow}px`);
  await blocks.nth(0).scrollIntoViewIfNeeded();
  await page.evaluate(() => window.scrollBy(0, -160));
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(OUT, `${phone ? "phone" : "desktop"}-allocation-citations.png`) });
  check(`card${tag}: no page errors`, errors.length === 0, errors);
  await ctx.close();
}

(async () => {
  const browser = await chromium.launch();
  try {
    await run(browser, false);
    await run(browser, true);
  } finally {
    await browser.close();
    fs.writeFileSync(path.join(OUT, "citations-results.txt"), results.join("\n") + "\n");
  }
  process.exit(results.some((r) => r.startsWith("FAIL")) ? 1 : 0);
})();
