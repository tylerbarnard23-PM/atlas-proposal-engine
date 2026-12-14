// PR 2 (discovery screens): Okafor acceptance on desktop and iPhone 13. Fictional household only; isolated *.localhost origin.
// Usage: node run.cjs <okaforPdfDir> <outDir> <origin>
//   e.g. node docs/evidence/discovery-screens-2026-12-14/run.cjs ./okafor-pdfs ./out http://okafor-disc.localhost:3217
// Scenarios, each on desktop and phone, each in a fresh browser context:
//   incomplete        - onboard from the synthetic statement; required progress; Concentrations required for the
//                       concentrated stocks; readiness links land on the question.
//   migration         - restore a v11 backup made before PR 1: the ten core answers stay reviewed; the new required
//                       items are listed, not invented.
//   declined          - cash flow Declined and behaviour Unknown, each with a note: no value is recorded or shown.
//   conflicting       - willingness Moderate, capacity High: the assessment needs a reconciliation before review.
//   complete          - every required item answered and reviewed; the preview shows the reviewed assessment.
//   changed-after-review - capacity changes: the assessment needs a new review; the preview shows Not assessed.
const { chromium, devices } = require("playwright");
const fs = require("node:fs");
const path = require("node:path");
const [PDFS, OUT, ORIGIN] = process.argv.slice(2);
const BACKUP = path.join(__dirname, "okafor-existing-client-v11.json");
const results = [];
const check = (name, pass, detail = "") => {
  const d = typeof detail === "string" ? detail : JSON.stringify(detail);
  results.push(`${pass ? "PASS" : "FAIL"}  ${name}${d ? `: ${d}` : ""}`);
  console.log(results.at(-1));
};
const squash = (t) => String(t).replace(/\s+/g, " ").trim();
const CORE = ["objectives", "timeHorizon", "income", "liquidity", "lossWillingness", "lossAbility", "taxSensitivity", "securitiesToRetain", "restrictedInvestments", "otherConstraints"];

async function context(browser, phone) {
  const ctx = await browser.newContext({ ...(phone ? devices["iPhone 13"] : { viewport: { width: 1360, height: 900 }, deviceScaleFactor: 2 }) });
  const page = await ctx.newPage();
  page.setDefaultTimeout(30000);
  page.on("dialog", (d) => d.dismiss());
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e).split("\n")[0]));
  return { ctx, page, errors };
}
const q = (page, id) => page.locator(`section[data-question="${id}"]`);
const status = (page, id) => q(page, id).getAttribute("data-status");
const shot = (page, name, full = false) => page.screenshot({ path: path.join(OUT, `${name}.png`), fullPage: full });
const at = async (page, selector) => {
  await page.evaluate((s) => document.querySelector(s)?.scrollIntoView({ block: "start" }), selector);
  await page.waitForTimeout(250);
};
const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
async function goals(page) {
  await page.goto(`${ORIGIN}/engagement/client/goals`, { waitUntil: "networkidle" });
  await page.locator("#client-discovery").waitFor();
}
async function review(page) {
  await page.goto(`${ORIGIN}/engagement/deliver/review`, { waitUntil: "networkidle" });
  await page.getByTestId("readiness-panel").first().waitFor();
}
/** The saved Okafor client, whichever engagement key holds it. */
const savedClient = (page) =>
  page.evaluate(() => {
    for (let i = 0; i < localStorage.length; i++) {
      try {
        const c = JSON.parse(localStorage.getItem(localStorage.key(i)))?.state?.client;
        if (c && /Okafor/.test(c.householdName ?? "")) return c;
      } catch {}
    }
    return null;
  });
async function cantAnswer(page, id, choice, note) {
  const s = q(page, id);
  await s.getByTestId(`cant-answer-${id}`).click();
  if (choice) await s.getByRole("button", { name: choice }).click();
  await s.getByLabel("Why (required)").fill(note);
  await s.getByRole("button", { name: /^Record as/ }).click();
}
const level = (page, id, word) => q(page, id).getByRole("button", { name: word, exact: true }).click();

async function incomplete(browser, phone) {
  const tag = phone ? " (phone)" : "";
  const p = phone ? "phone-" : "desktop-";
  const { ctx, page, errors } = await context(browser, phone);
  await page.goto(`${ORIGIN}/clients`, { waitUntil: "networkidle" });
  await page.getByTestId("clients-upload").first().click();
  await page.waitForURL((u) => u.pathname === "/onboarding");
  await page.getByTestId("household-name").fill("Okafor Household");
  await page.getByTestId("client-name").fill("Daniel & Priya Okafor (fictional)");
  await page.getByTestId("statement-file").setInputFiles(path.join(PDFS, "okafor-joint-brokerage-2026-11-30.pdf"));
  await page.getByTestId("statement-review").waitFor();
  await page.getByTestId("commit-statement").click();
  await page.getByTestId("statement-added").waitFor();
  await goals(page);
  const progress = squash(await page.getByTestId("discovery-progress").innerText());
  check(`incomplete${tag}: progress counts required items and nothing is complete`, /0 of \d+ required items complete/.test(progress), progress);
  const conc = q(page, "concentrations");
  const rows = squash(await conc.getByTestId("concentration-row").allInnerTexts().then((a) => a.join(" | ")));
  check(
    `incomplete${tag}: Concentrated positions is required and lists AAPL, NVDA and MSFT, each "Intent not recorded"`,
    (await conc.getAttribute("data-requirement")) === "required" && /AAPL|Apple/.test(rows) && /NVDA|NVIDIA/i.test(rows) && /MSFT|Microsoft/.test(rows) && (rows.match(/Intent not recorded/g) ?? []).length >= 3,
    rows.slice(0, 240)
  );
  check(`incomplete${tag}: no risk level is preselected`, (await q(page, "riskAssessment").locator('[aria-pressed="true"]').allInnerTexts()).join() === "Not assessed yet");
  await shot(page, `${p}01-incomplete-top`);
  await at(page, 'section[data-question="concentrations"]');
  await shot(page, `${p}02-incomplete-concentrations`);
  await review(page);
  const links = page.getByTestId("readiness-links-client_discovery");
  const linkText = squash(await links.innerText());
  check(`incomplete${tag}: readiness lists each open required question with a link`, /Overall risk assessment/.test(linkText) && /Concentrated positions/.test(linkText) && /Response to a market decline/.test(linkText), linkText.slice(0, 260));
  await at(page, '[data-testid="readiness-links-client_discovery"]');
  await shot(page, `${p}03-incomplete-readiness`);
  await links.getByRole("link", { name: "Concentrated positions" }).click();
  await page.waitForURL((u) => u.hash === "#dq-concentrations");
  await page.locator("#dq-concentrations").waitFor();
  await page.waitForTimeout(500);
  const inView = await page.locator("#dq-concentrations").evaluate((el) => {
    const r = el.getBoundingClientRect();
    return r.top >= 0 && r.top < window.innerHeight;
  });
  check(`incomplete${tag}: the readiness link opens Goals at the question`, inView, page.url().replace(ORIGIN, ""));
  await shot(page, `${p}04-incomplete-link-landed`);
  check(`incomplete${tag}: no horizontal overflow; no page errors`, (await overflow(page)) <= 0 && errors.length === 0, errors.slice(0, 2).join(" | "));
  await ctx.close();
}

async function existingClient(browser, phone) {
  const tag = phone ? " (phone)" : "";
  const p = phone ? "phone-" : "desktop-";
  const { ctx, page, errors } = await context(browser, phone);
  // Migration: a v11 backup saved before the new discovery questions existed.
  await page.goto(`${ORIGIN}/clients`, { waitUntil: "networkidle" });
  await page.getByTestId("clients-restore-file").setInputFiles(BACKUP);
  await page.getByTestId("restore-confirm").click();
  await page.waitForURL((u) => u.pathname === "/dashboard");
  await goals(page);
  const core = await Promise.all(CORE.map((id) => status(page, id)));
  check(`migration${tag}: the ten core answers reviewed on 10 Dec stay reviewed`, core.every((s) => s === "reviewed"), Object.fromEntries(CORE.map((id, i) => [id, core[i]])));
  const fresh = Object.fromEntries(await Promise.all(["behaviour", "riskAssessment", "concentrations"].map(async (id) => [id, `${await q(page, id).getAttribute("data-requirement")}/${await status(page, id)}`])));
  check(`migration${tag}: behaviour, assessment and concentrations are required and not yet discussed (nothing invented)`, Object.values(fresh).every((v) => v === "required/not_discussed"), fresh);
  const c0 = await savedClient(page);
  check(`migration${tag}: no assessment or behaviour value was created by the migration`, !c0?.discovery?.riskAssessment && !c0?.discovery?.behaviour, Object.keys(c0?.discovery ?? {}));
  await shot(page, `${p}10-migration-top`);
  await review(page);
  const linkText = squash(await page.getByTestId("readiness-links-client_discovery").innerText());
  check(`migration${tag}: readiness lists only the new required items`, /Response to a market decline/.test(linkText) && /Overall risk assessment/.test(linkText) && /Concentrated positions/.test(linkText) && !/Objectives|Time horizon/.test(linkText), linkText.slice(0, 260));
  await at(page, '[data-testid="readiness-links-client_discovery"]');
  await shot(page, `${p}11-migration-readiness`);

  // Declined and Unknown: no value is recorded or shown.
  await goals(page);
  await cantAnswer(page, "cashFlow", "Chose not to say", "Prefers not to share income and expenses (synthetic).");
  await cantAnswer(page, "behaviour", "Doesn’t know, or not available yet", "Wants to discuss with Priya first (synthetic).");
  const cf = squash(await q(page, "cashFlow").innerText());
  const bh = squash(await q(page, "behaviour").innerText());
  check(`declined${tag}: cash flow shows Declined to share, its note, and no value`, /Declined to share\. No value is recorded or assumed/.test(cf) && (await q(page, "cashFlow").getAttribute("data-state")) === "declined", cf.slice(0, 200));
  check(`unknown${tag}: behaviour shows Unknown, its note, and no value`, /Unknown\. No value is recorded or assumed/.test(bh) && (await q(page, "behaviour").getAttribute("data-state")) === "unknown", bh.slice(0, 200));
  const c1 = await savedClient(page);
  check(`declined${tag}: nothing is saved as a cash-flow or behaviour value`, c1?.discovery?.cashFlow === undefined && c1?.discovery?.behaviour === undefined, { cashFlow: c1?.discovery?.cashFlow, behaviour: c1?.discovery?.behaviour });
  const restsOn = squash(await q(page, "riskAssessment").getByTestId("on-file").innerText());
  check(`unknown${tag}: the assessment's "what it rests on" shows decline responses Not recorded`, /Decline responses Not recorded/.test(restsOn), restsOn);
  await at(page, 'section[data-question="cashFlow"]');
  await shot(page, `${p}20-declined-cashflow`);
  await at(page, 'section[data-question="behaviour"]');
  await shot(page, `${p}21-unknown-behaviour`);

  // Conflicting: willingness Moderate and capacity High (from the backup) need a reconciliation.
  await level(page, "riskAssessment", "Moderate");
  await q(page, "riskAssessment").getByLabel("Rationale (required)").fill("Moderate overall: long horizon, but the client would sell some in a fall (synthetic).");
  const recon = q(page, "riskAssessment").getByLabel(/Willingness \(Moderate\) and capacity \(High\) differ/);
  check(`conflicting${tag}: the assessment asks how willingness (Moderate) and capacity (High) were reconciled`, await recon.isVisible());
  const openBefore = squash(await q(page, "riskAssessment").innerText());
  check(`conflicting${tag}: the missing reconciliation is shown as open`, /reconcil/i.test(openBefore), openBefore.slice(0, 300));
  await at(page, 'section[data-question="riskAssessment"]');
  await shot(page, `${p}30-conflicting-assessment`, false);
  await recon.fill("Capacity is high, but the client's stated comfort is moderate; the lower level governs (synthetic).");

  // Complete: answer behaviour, record intent for each concentration, review.
  await q(page, "behaviour").getByRole("button", { name: "Record an answer instead" }).click();
  await q(page, "behaviour").getByRole("button", { name: "Sell some", exact: true }).click();
  await q(page, "behaviour").getByRole("button", { name: "A balance of steadiness and growth", exact: true }).click();
  await q(page, "behaviour").getByRole("button", { name: "10 to 20%", exact: true }).click();
  await q(page, "behaviour").getByRole("button", { name: "Held", exact: true }).click();
  await q(page, "behaviour").getByLabel("When was that? (in the client’s words)").fill("2020, when markets fell (synthetic)");
  const conc = q(page, "concentrations");
  const n = await conc.getByTestId("concentration-row").count();
  for (let i = 0; i < n; i++) await conc.getByTestId("concentration-row").nth(i).getByRole("button", { name: "Reduce gradually", exact: true }).click();
  await page.getByTestId("record-review").click();
  await page.waitForTimeout(400);
  const progress = squash(await page.getByTestId("discovery-progress").innerText());
  const statuses = Object.fromEntries(await Promise.all(["behaviour", "riskAssessment", "concentrations", "cashFlow"].map(async (id) => [id, await status(page, id)])));
  check(`complete${tag}: required discovery is complete after review`, /Required discovery complete/.test(progress) && statuses.behaviour === "reviewed" && statuses.riskAssessment === "reviewed" && statuses.concentrations === "reviewed", { progress, statuses });
  check(`complete${tag}: the declined cash flow is still declined and doesn't block`, (await q(page, "cashFlow").getAttribute("data-state")) === "declined");
  await page.evaluate(() => window.scrollTo(0, 0));
  await shot(page, `${p}40-complete-top`);
  await review(page);
  const left = page.getByTestId("readiness-links-client_discovery");
  check(`complete${tag}: readiness no longer lists discovery questions`, (await left.count()) === 0, (await left.count()) ? squash(await left.innerText()) : "");
  await page.goto(`${ORIGIN}/pdf-preview`, { waitUntil: "networkidle" });
  const row = page.frameLocator("iframe").first().getByTestId("pdf-risk-assessment").first();
  await row.waitFor();
  const reviewed = squash(await row.innerText());
  check(`complete${tag}: the preview shows the reviewed assessment`, /^Moderate, documented by your advisor \(reviewed /.test(reviewed), reviewed);
  await row.scrollIntoViewIfNeeded();
  await shot(page, `${p}41-complete-preview-row`);

  // Changed after review: capacity changes, so the assessment needs a new review.
  await goals(page);
  await level(page, "lossAbility", "Moderate");
  await page.waitForTimeout(300);
  const ra = await status(page, "riskAssessment");
  const raText = squash(await q(page, "riskAssessment").innerText());
  check(`changed-after-review${tag}: the assessment needs a new review once capacity changes`, ra === "review_stale" || /review/i.test(raText), { status: ra, text: raText.slice(0, 240) });
  const progress2 = squash(await page.getByTestId("discovery-progress").innerText());
  check(`changed-after-review${tag}: required discovery is no longer complete`, !/Required discovery complete/.test(progress2), progress2);
  await at(page, 'section[data-question="riskAssessment"]');
  await shot(page, `${p}50-changed-assessment`);
  await page.goto(`${ORIGIN}/pdf-preview`, { waitUntil: "networkidle" });
  const row2 = page.frameLocator("iframe").first().getByTestId("pdf-risk-assessment").first();
  await row2.waitFor();
  const stale = squash(await row2.innerText());
  check(`changed-after-review${tag}: the preview shows Not assessed`, stale === "Not assessed", stale);
  await row2.scrollIntoViewIfNeeded();
  await shot(page, `${p}51-changed-preview-row`);
  check(`existing client${tag}: no horizontal overflow; no page errors`, (await overflow(page)) <= 0 && errors.length === 0, errors.slice(0, 2).join(" | "));
  await ctx.close();
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();
  for (const phone of [false, true]) {
    for (const scenario of [incomplete, existingClient]) {
      try {
        await scenario(browser, phone);
      } catch (e) {
        check(`${scenario.name}${phone ? " (phone)" : ""}: script`, false, String(e).split("\n")[0]);
      }
    }
  }
  await browser.close();
  fs.writeFileSync(path.join(OUT, "results.txt"), results.join("\n") + "\n");
  const failed = results.filter((r) => r.startsWith("FAIL")).length;
  console.log(`\n${results.length - failed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
