// Task 3 evidence: the fictional Okafor household (synthetic joint brokerage statement) from statement upload through
// the engagement, before and after four-stage navigation. Local production build on an isolated origin
// (stages.localhost), no connector, no Claude. Usage: node run.cjs <outDir> <desktop|mobile> <before|after> <origin>
const path = require("node:path");
const fs = require("node:fs");
const { chromium, devices } = require("playwright");

const [OUT, DEVICE = "desktop", MODE = "after", O = "http://stages.localhost:3978"] = process.argv.slice(2);
fs.mkdirSync(OUT, { recursive: true });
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
const settle = async (page) => {
  await page.waitForLoadState("networkidle").catch(() => {});
  await page.waitForTimeout(500);
};
const where = (page) => {
  const u = new URL(page.url());
  return u.pathname + u.search + u.hash;
};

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
  const noSideScroll = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
  const pillText = async () => ((await page.getByTestId("readiness-pill").innerText().catch(() => "")) || "").replace(/\s+/g, " ").trim();

  // 1. Statement-first onboarding: the Okafor statement, then most goals (unchanged by this task).
  await page.goto(`${O}/`);
  await page.getByTestId("upload-statements").click();
  await page.waitForURL((u) => u.pathname === "/onboarding");
  await page.getByTestId("household-name").fill("Okafor Household");
  await page.getByTestId("statement-file").setInputFiles(PDF);
  await page.getByTestId("commit-statement").click();
  await page.getByTestId("statement-added").waitFor();
  await settle(page);
  await shot(page, "onboarding-statement", { fullPage: false });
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
  await settle(page);
  await shot(page, "onboarding-goals", { fullPage: false });

  if (MODE === "before") {
    // Today: the same journey crosses the sidebar's pages. Count the menu, and look for one on a phone.
    await page.getByTestId("prepare-with-claude").first().click();
    await page.waitForURL((u) => u.pathname === "/copilot");
    await settle(page);
    const menu = await page.locator("aside nav a").count();
    const menuVisible = await page.locator("aside nav").isVisible().catch(() => false);
    note("sidebar entries", { menu, visible: menuVisible });
    for (const [name, url] of [["home", "/dashboard"], ["client-objectives", "/client-objectives"], ["client-profile", "/client-profile"], ["accounts", "/accounts-assets"], ["claude", "/copilot"], ["recommendations", "/recommendations"], ["review", "/review"], ["pdf-preview", "/pdf-preview"]]) {
      await page.goto(`${O}${url}`);
      await settle(page);
      await shot(page, name, { fullPage: false });
    }
    fs.writeFileSync(path.join(OUT, `${P}-results.json`), JSON.stringify({ sidebarEntries: menu, sidebarVisible: menuVisible }, null, 2));
    fs.writeFileSync(path.join(OUT, `${P}-log.txt`), log.join("\n") + "\n");
    await browser.close();
    return;
  }

  // 2. Onboarding hands over to the Proposal stage (its link still says /copilot; the redirect keeps it working).
  await page.getByTestId("prepare-with-claude").first().click();
  await page.waitForURL((u) => u.pathname === "/engagement/proposal/claude");
  check("onboarding's Prepare with Claude opens the Proposal stage", true, where(page));

  // 3. The four stages, from the stage rail: one screen each, one next step each, no sideways scroll.
  const stages = [];
  for (const st of ["client", "portfolio", "proposal", "deliver"]) {
    await page.getByTestId("stage-rail").locator(`a[data-stage="${st}"]`).click();
    await page.waitForURL((u) => u.pathname.startsWith(`/engagement/${st}/`));
    await settle(page);
    await shot(page, `stage-${st}`, { fullPage: false });
    stages.push({
      stage: st,
      at: where(page),
      current: await page.locator(`a[data-stage="${st}"][aria-current="page"]`).count(),
      nextSteps: await page.getByTestId("next-step").count(),
      buttons: await page.getByTestId("next-go").count(),
      next: await page.getByTestId("next-label").innerText(),
      tabs: await page.getByTestId("section-tabs").locator("a").count(),
      fits: await noSideScroll(),
    });
  }
  note("stages", stages);
  check("four primary stages, opened from the rail, each marked current", stages.every((s) => s.current === 1) && (await page.getByTestId("stage-rail").locator("a").count()) === 4, stages.map((s) => s.at));
  check("every stage screen shows exactly one next step with one button", stages.every((s) => s.nextSteps === 1 && s.buttons === 1), stages.map((s) => s.next));
  check("no sideways scroll on any stage", stages.every((s) => s.fits), stages.map((s) => s.fits));

  // 4. Home and Firm settings: reachable from the top bar, outside the stages.
  await page.getByTestId("home-link").click();
  await page.waitForURL((u) => u.pathname === "/dashboard");
  await settle(page);
  await shot(page, "home", { fullPage: false });
  const homeNext = await page.getByTestId("next-step").count();
  await page.getByTestId("firm-link").click();
  await page.waitForURL((u) => u.pathname === "/firm-branding");
  await settle(page);
  await shot(page, "firm", { fullPage: false });
  const firmTabs = await page.getByTestId("section-tabs").locator("a").allInnerTexts();
  const firmNext = await page.getByTestId("next-step").count();
  check("Home and Firm settings sit in the top bar; Firm shows its pages and no next step", homeNext === 1 && firmNext === 0 && firmTabs.length === 4, { homeNext, firmNext, firmTabs });

  // 5. Every replaced address lands on its stage, with its query and #anchor intact.
  const legacy = [
    ["/client-objectives#client-discovery", "/engagement/client/goals#client-discovery"],
    ["/client-profile", "/engagement/client/profile"],
    ["/accounts-assets?review=1", "/engagement/portfolio/accounts?review=1"],
    ["/import-center", "/engagement/portfolio/statements"],
    ["/statement-workbench", "/engagement/portfolio/workbench"],
    ["/copilot?share=grant_demo_x&update=1", "/engagement/proposal/claude?share=grant_demo_x&update=1"],
    ["/copilot?view=checks", "/engagement/proposal/claude?view=checks"],
    ["/use-in-claude/share", "/engagement/proposal/claude?update=1"],
    ["/recommendations?view=all", "/engagement/proposal/recommendations?view=all"],
    ["/allocation-desk", "/engagement/proposal/allocation"],
    ["/review", "/engagement/deliver/review"],
    ["/pdf-preview", "/engagement/deliver/documents"],
    ["/proposal-builder", "/engagement/deliver/contents"],
    ["/engagement/portfolio", "/engagement/portfolio/accounts"],
  ];
  const landed = [];
  for (const [from, to] of legacy) {
    await page.goto(`${O}${from}`);
    await settle(page);
    landed.push({ from, to, at: where(page), ok: where(page) === to });
  }
  const bad = landed.filter((l) => !l.ok);
  check("every replaced address lands on its stage with query and anchor", bad.length === 0, bad.length ? bad : `${landed.length} addresses`);
  // The anchor is reached once the section renders.
  await page.goto(`${O}/client-objectives#client-discovery`);
  await settle(page);
  const anchorInView = await page.locator("#client-discovery").evaluate((el) => {
    const r = el.getBoundingClientRect();
    return r.top < window.innerHeight && r.bottom > 0;
  });
  check("a legacy #anchor scrolls into view on the stage", anchorInView, "#client-discovery");
  const kept = [];
  for (const p of ["/firm-branding", "/assumptions-disclosures", "/market-data", "/settings", "/onboarding", "/dashboard"]) {
    await page.goto(`${O}${p}`);
    await settle(page);
    kept.push({ p, at: where(page) });
  }
  check("Home, Firm pages and onboarding keep their addresses", kept.every((k) => k.at === k.p), kept.filter((k) => k.at !== k.p));
  // Claude review links keep their share parameters on the Claude section (the share itself is not found here).
  await page.goto(`${O}/copilot?share=grant_demo_x`);
  await settle(page);
  await shot(page, "legacy-claude-review-link", { fullPage: false });

  // 6. Follow the next step: Client, then Portfolio, then Proposal; the count falls as each is done.
  await page.goto(`${O}/engagement/client/goals`);
  await settle(page);
  const before = await pillText();
  const first = await page.getByTestId("next-label").innerText();
  const firstButton = await page.getByTestId("next-go").innerText();
  await page.getByTestId("next-go").click();
  await page.waitForURL((u) => u.pathname === "/engagement/client/profile");
  await settle(page);
  const showMe = await page.getByTestId("next-go").innerText();
  await page.getByTestId("next-go").click();
  await page.waitForTimeout(800);
  const focused = await page.evaluate(() => document.activeElement?.tagName + ":" + (document.activeElement?.textContent ?? "").slice(0, 40));
  check("the next step opens its section, then Show me focuses it", /Profile/.test(firstButton) && /Show me/.test(showMe) && /^H1:/.test(focused), { first, firstButton, showMe, focused });
  await shot(page, "next-client-profile", { fullPage: false });
  await page.locator('xpath=//label[normalize-space()="Full name"]/following-sibling::input[1]').fill("Daniel Okafor");
  await settle(page);
  const second = await page.getByTestId("next-label").innerText();
  await page.getByTestId("next-go").click();
  await page.waitForURL((u) => u.pathname === "/engagement/portfolio/accounts");
  await settle(page);
  await shot(page, "next-portfolio-accounts", { fullPage: false });
  // Accounts & Assets' own review (unchanged): confirm the statement values in one action.
  const all = page.getByRole("button", { name: /Confirm all without flags/ });
  const confirmed = Number(((await all.innerText()).match(/\((\d+)\)/) ?? [])[1] ?? 0);
  await all.click();
  await settle(page);
  const third = await page.getByTestId("next-label").innerText();
  await page.getByTestId("next-go").click();
  await page.waitForURL((u) => u.pathname === "/engagement/proposal/recommendations");
  await settle(page);
  await shot(page, "next-proposal-recommendations", { fullPage: false });
  const after = await pillText();
  check("following the next step moves Client → Portfolio → Proposal as items are done", /client profile/i.test(first) && /holdings/i.test(second) && /recommendation/i.test(third) && confirmed > 0, { first, second, third, confirmed, pill: [before, after] });
  await page.getByTestId("stage-rail").locator('a[data-stage="deliver"]').click();
  await page.waitForURL((u) => u.pathname.startsWith("/engagement/deliver/"));
  await settle(page);
  await shot(page, "deliver-locked", { fullPage: false });
  const deliverCount = Number(await page.getByTestId("readiness-panel").getAttribute("data-count"));
  check("Deliver keeps the final PDF locked until readiness passes (count from the shared evaluator)", deliverCount >= 1 && (await page.getByText(/Approve version 1/).count()) > 0, { deliverCount, pill: after });

  fs.writeFileSync(path.join(OUT, `${P}-results.json`), JSON.stringify(results, null, 2));
  fs.writeFileSync(path.join(OUT, `${P}-log.txt`), log.join("\n") + "\n");
  await browser.close();
  if (results.some((r) => !r.pass)) process.exitCode = 1;
})().catch((e) => {
  console.error(e);
  fs.writeFileSync(path.join(OUT, `${P}-log.txt`), log.join("\n") + `\nERROR ${e.stack}\n`);
  process.exit(2);
});
