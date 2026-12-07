// #127: no echo between tabs on any page. For each app page: two tabs of that page plus a third tab that changes a
// holding's value (so everything derived from holdings is derived again). Counts each tab's saves of the workspace
// while idle and after the change. A page that saved re-derived data with fresh ids or times would make the two tabs
// re-save each other's work without end; Portfolio checks did, before setInsights skipped identical checks.
// Fictional seed data on an isolated *.localhost origin, one fresh browser context per page.
// Usage: node echo-sweep.cjs <outDir> <origin> [route,route...]
const { chromium } = require("playwright");
const fs = require("node:fs");
const path = require("node:path");
const [OUT, ORIGIN, ONLY] = process.argv.slice(2);
const rows = [];
const ROUTES = ONLY ? ONLY.split(",") : ["/dashboard", "/client-profile", "/client-objectives", "/import-center", "/statement-workbench", "/accounts-assets", "/market-data", "/allocation-desk", "/recommendations", "/copilot", "/insights", "/proposal-builder", "/pdf-preview", "/review", "/assumptions-disclosures", "/firm-branding", "/settings"];
(async () => {
  const b = await chromium.launch();
  for (const r of ROUTES) {
    const ctx = await b.newContext({ viewport: { width: 1280, height: 800 } });
    await ctx.addInitScript(() => { const o = Storage.prototype.setItem; window.__saves = 0; Storage.prototype.setItem = function (k, v) { if (k === "atlas-proposal-engine") window.__saves++; return o.call(this, k, v); }; });
    const t1 = await ctx.newPage(); const t2 = await ctx.newPage(); const a = await ctx.newPage();
    for (const t of [t1, t2, a]) t.on("pageerror", (e) => console.log("PAGEERROR", r, e.message.slice(0, 160)));
    await t1.goto(ORIGIN + r); await t2.goto(ORIGIN + r);
    await a.goto(ORIGIN + "/accounts-assets"); await a.getByRole("heading", { name: "Accounts & Assets" }).waitFor({ timeout: 30000 });
    await a.waitForTimeout(2500);
    for (const t of [t1, t2, a]) await t.evaluate(() => (window.__saves = 0));
    await a.waitForTimeout(2000);
    const idle = [await t1.evaluate(() => window.__saves), await t2.evaluate(() => window.__saves)];
    for (const t of [t1, t2, a]) await t.evaluate(() => (window.__saves = 0));
    // A holding value change, so every view re-derives what depends on holdings (portfolio checks included).
    await a.locator("tr", { hasText: "AAPL · Equity" }).last().click();
    await a.getByText("Holding Detail").waitFor();
    await a.locator("label", { hasText: /advisor override/i }).locator("xpath=following::input[1]").fill("1250000");
    await a.getByRole("button", { name: "Save advisor override" }).click();
    await a.waitForTimeout(3500);
    const edit = [await t1.evaluate(() => window.__saves), await t2.evaluate(() => window.__saves), await a.evaluate(() => window.__saves)];
    const kinds = [];
    for (const t of [t1, t2, a]) kinds.push(await t.locator('[data-testid="tab-sync-notice"]').getAttribute("data-kind", { timeout: 300 }).catch(() => "none"));
    const pass = idle.every((n) => n === 0) && edit[0] <= 1 && edit[1] <= 1 && edit[2] === 1 && !kinds.includes("refused");
    rows.push({ route: r, idleSaves: idle, savesAfterOneChange: { tab1: edit[0], tab2: edit[1], editor: edit[2] }, notices: kinds, pass });
    console.log(`${pass ? "PASS" : "FAIL"}  ${r.padEnd(26)} idle ${JSON.stringify(idle)}  after one change ${JSON.stringify(edit)}  notices ${JSON.stringify(kinds)}`);
    await ctx.close();
  }
  await b.close();
  fs.writeFileSync(path.join(OUT, "results-echo-sweep.json"), JSON.stringify(rows, null, 2));
  console.log(`echo sweep: ${rows.filter((x) => x.pass).length} of ${rows.length} pages`);
})();
