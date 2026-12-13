// Task 2 evidence: where readiness appears for the fictional Okafor household (the synthetic joint brokerage
// statement), before and after the unified readiness change. Local production build on an isolated origin
// (readiness.localhost:3977), no connector, no Claude. Usage: node run.cjs <outDir> <desktop|mobile> <before|after>
const path = require("node:path");
const fs = require("node:fs");
const { chromium, devices } = require("playwright");

const [OUT, DEVICE = "desktop", MODE = "after"] = process.argv.slice(2);
fs.mkdirSync(OUT, { recursive: true });
const O = "http://readiness.localhost:3977";
const PDF = path.join(__dirname, "..", "statement-first-onboarding-2026-12-08", "statements", "okafor-joint-brokerage-2026-11-30.pdf");
const P = `${DEVICE === "mobile" ? "m" : "d"}-${MODE}`;
const results = [];
const log = [];
const note = (s, d = "") => {
  const line = `${new Date().toISOString().slice(11, 19)} ${s}${d ? "  " + (typeof d === "string" ? d : JSON.stringify(d)) : ""}`;
  log.push(line);
  console.log(line);
};
const check = (name, pass, detail = "") => {
  results.push({ device: DEVICE, mode: MODE, name, pass: !!pass, detail: typeof detail === "string" ? detail : JSON.stringify(detail) });
  note(`${pass ? "PASS" : "FAIL"} ${name}`, detail);
};
let n = 0;
const shot = (page, name, opts = {}) => page.screenshot({ path: path.join(OUT, `${P}-${String(++n).padStart(2, "0")}-${name}.png`), ...opts });

(async () => {
  const browser = await chromium.launch();
  const opts = DEVICE === "mobile" ? { ...devices["iPhone 13"] } : { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 };
  const ctx = await browser.newContext(opts);
  const page = await ctx.newPage();
  page.setDefaultTimeout(30_000);
  page.on("dialog", (d) => d.accept());
  page.on("pageerror", (e) => note("PAGEERROR", e.message.slice(0, 300)));
  const q = (id) => page.locator(`section[data-question="${id}"]`);
  const choose = (id, name) => q(id).getByRole("button", { name, exact: true }).click();

  // Onboarding: the Okafor statement, then most goals. Two questions are left for later, and nothing is reviewed yet.
  await page.goto(`${O}/`);
  await page.getByTestId("upload-statements").click();
  await page.waitForURL((u) => u.pathname === "/onboarding");
  await page.getByTestId("household-name").fill("Okafor Household");
  await page.getByTestId("statement-file").setInputFiles(PDF);
  await page.getByTestId("commit-statement").click();
  await page.getByTestId("statement-added").waitFor();
  await page.getByTestId("continue-to-goals").click();
  await page.waitForURL(/\/onboarding\/goals$/);
  await q("objectives").getByRole("button", { name: "Grow wealth", exact: true }).first().click();
  await page.locator("#dq-timeHorizon-years").fill("15");
  await page.locator("#dq-timeHorizon-years").blur();
  await choose("liquidity", "No planned withdrawals");
  await choose("income", "No income needed");
  await choose("lossWillingness", "Low");
  await choose("lossAbility", "Moderate");
  await choose("taxSensitivity", "High");
  await choose("securitiesToRetain", "None");

  const pages = [
    ["dashboard", "/dashboard"],
    ["proposal-builder", "/proposal-builder"],
    ["pdf-preview", "/pdf-preview"],
    ["review", "/review"],
  ];
  const counts = {};
  for (const [name, url] of pages) {
    await page.goto(`${O}${url}`);
    await page.waitForLoadState("networkidle");
    await page.waitForTimeout(400);
    await shot(page, name, { fullPage: true });
    const main = await page.locator("main").innerText();
    fs.writeFileSync(path.join(OUT, `${P}-${name}.txt`), main);
    if (MODE === "after") {
      const panel = page.getByTestId("readiness-panel");
      counts[name] = Number(await panel.getAttribute("data-count"));
    }
  }
  // The top bar pill and its menu, on the dashboard.
  await page.goto(`${O}/dashboard`);
  await page.waitForLoadState("networkidle");
  const pill = page.getByTestId("readiness-pill").or(page.locator("header button", { hasText: "Final PDF" })).first();
  if (await pill.count()) {
    const pillText = await pill.innerText();
    note("pill", pillText);
    if (MODE === "after") counts.pill = Number(pillText.match(/(\d+)/)?.[1]);
    await pill.click().catch(() => {});
    await page.waitForTimeout(300);
    await shot(page, "pill-open");
  }

  if (MODE === "after") {
    const values = Object.values(counts);
    check("one count: the pill and the panel on Dashboard, Proposal Builder, PDF Preview and Review agree", values.length === 5 && values.every((v) => v === values[0] && v > 0), counts);
    await page.goto(`${O}/dashboard`);
    const panel = page.getByTestId("readiness-panel");
    const groups = await panel.locator("[data-stage]").evaluateAll((els) => els.map((e) => e.getAttribute("data-stage")));
    check("required items are grouped by stage, in stage order", groups.length > 0 && groups.every((g, i) => i === 0 || ["client", "portfolio", "proposal", "deliver"].indexOf(g) > ["client", "portfolio", "proposal", "deliver"].indexOf(groups[i - 1])), groups);
    const items = await panel.locator('[data-kind="required"]').count();
    check("the panel lists exactly the counted items", items === counts.pill, { items, count: counts.pill });
    await panel.getByTestId("readiness-optional").locator("summary").first().click();
    await panel.locator('[data-kind="required"] summary').first().click();
    await panel.screenshot({ path: path.join(OUT, `${P}-${String(++n).padStart(2, "0")}-panel-open.png`) });
    const optional = await panel.getByTestId("readiness-optional").innerText().catch(() => "");
    check("optional items are separate and not counted", /Optional/.test(optional) && /open discovery question|answer/.test(optional) && (await panel.locator('[data-kind="optional"]').count()) > 0 && Number(await panel.getAttribute("data-count")) === counts.pill, optional.split("\n").slice(0, 4));
    const sidebarNumbers = DEVICE === "desktop" ? await page.locator("aside nav a span.rounded-full").count() : 0;
    check("no competing per-page numbers in the side menu", sidebarNumbers === 0, { sidebarNumbers });
    // A Fix link goes straight to the page that resolves the item.
    const fix = panel.locator('[data-kind="required"] a').first();
    const href = await fix.getAttribute("href");
    await fix.click();
    await page.waitForURL((u) => href.startsWith(u.pathname));
    check("a Fix link opens the page that resolves the item", true, href);
    await shot(page, "fix-link-landing");
  }

  fs.writeFileSync(path.join(OUT, `${P}-results.json`), JSON.stringify(results, null, 2));
  fs.writeFileSync(path.join(OUT, `${P}-log.txt`), log.join("\n"));
  await browser.close();
  process.exit(results.every((r) => r.pass) ? 0 : 1);
})().catch(async (e) => {
  note("FAILED", e.message.split("\n")[0]);
  fs.writeFileSync(path.join(OUT, `${P}-results.json`), JSON.stringify(results, null, 2));
  fs.writeFileSync(path.join(OUT, `${P}-log.txt`), log.join("\n"));
  process.exit(2);
});
