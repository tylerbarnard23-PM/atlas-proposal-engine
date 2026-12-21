// Workstream A reproduction: the guided client-discovery questionnaire, driven only through the advisor's screens
// (statement import, then Client goals), on an isolated *.localhost origin. Nothing writes the store directly.
// usage: node repro.cjs <desktop|phone> <port> <policy: primary|diligent|probes> [tag]
const { chromium, devices } = require("playwright");
const fs = require("node:fs");
const path = require("node:path");

const VP = process.argv[2] === "phone" ? "phone" : "desktop";
const PORT = process.argv[3] || "3931";
const POLICY = process.argv[4] || "diligent";
const TAG = process.argv[5] || "before";
const ORIGIN = `http://cn-${TAG}-${POLICY}-${VP}.localhost:${PORT}`;
const DIR = __dirname;
const SHOTS = path.join(DIR, "shots");
const ctxOpts = VP === "phone" ? { ...devices["iPhone 13"] } : { viewport: { width: 1440, height: 900 } };

const M = { viewport: VP, policy: POLICY, tag: TAG, origin: ORIGIN, clicks: 0, fields: 0, reviews: 0, primary: 0, visits: {}, sequence: [], findings: [], errors: [], notes: [] };
const finding = (id, ok, detail) => { M.findings.push({ id, reproduced: ok, detail }); console.log(`[${VP}/${POLICY}] ${id} ${ok ? "REPRODUCED" : "not reproduced"} ${JSON.stringify(detail).slice(0, 400)}`); };
const note = (t) => { M.notes.push(t); console.log(`[${VP}/${POLICY}] ${t}`); };
const shot = (page, name) => page.screenshot({ path: path.join(SHOTS, `${TAG}-${POLICY}-${VP}-${name}.png`), fullPage: false });

async function main() {
  const browser = await chromium.launch();
  const ctx = await browser.newContext(ctxOpts);
  const page = await ctx.newPage();
  page.on("console", (m) => m.type() === "error" && M.errors.push(m.text().slice(0, 300)));
  page.on("pageerror", (e) => M.errors.push(String(e.message).slice(0, 300)));
  const click = async (loc) => { await loc.click(); M.clicks += 1; await page.waitForTimeout(150); };
  const fill = async (loc, v) => { await loc.fill(v); M.fields += 1; await page.waitForTimeout(100); };

  // 1. Statement import (the normal first-visit path), then Client goals.
  await page.goto(ORIGIN + "/clients", { waitUntil: "networkidle" });
  await page.waitForTimeout(800);
  await page.click("[data-testid=clients-upload]");
  await page.waitForURL(/onboarding/);
  await page.waitForTimeout(800);
  await page.fill("[data-testid=household-name]", "Okafor Household (fictional)");
  await page.fill("[data-testid=client-name]", "Daniel & Priya Okafor (fictional)");
  for (const [i, f] of ["okafor-brokerage.pdf", "okafor-ira.pdf"].entries()) {
    if (i > 0) await page.click("[data-testid=add-another-statement]");
    await page.setInputFiles("[data-testid=statement-file]", path.join(DIR, "input", f));
    await page.waitForSelector("[data-testid=commit-statement]", { timeout: 20000 });
    await page.click("[data-testid=confirm-statement-values]");
    await page.click("[data-testid=commit-statement]");
    await page.waitForTimeout(1200);
  }
  await page.click("[data-testid=continue-to-goals]");
  await page.waitForURL(/onboarding\/goals/);
  await page.waitForTimeout(900);
  // No pre-reviewed answers: everything starts at "Not discussed yet".
  const startCount = await page.locator("[data-testid=discovery-progress]").innerText();
  note(`start: ${startCount.split("\n")[0]}`);

  const G = "[data-testid=discovery-guided]";
  const L = () => page.locator(G);
  const btn = (t, n = 0) => click(L().getByRole("button", { name: t, exact: true }).nth(n));
  const ANSWER = {
    objectives: async () => btn("Preserve wealth"),
    timeHorizon: async () => fill(L().getByLabel("YEARS"), "12"),
    income: async () => btn("No income needed"),
    liquidity: async () => { await btn("Planned withdrawal"); await fill(L().getByLabel("AMOUNT (IF KNOWN)"), "250000"); await L().getByLabel("CURRENCY").selectOption("USD"); M.clicks += 1; await btn("Within 1 year"); },
    lossWillingness: async () => { await btn("Moderate"); await fill(L().getByLabel(/RATIONALE/i), "Accepts a moderate fall; stated in the meeting (fictional)."); },
    lossAbility: async () => { await btn("Moderate"); await fill(L().getByLabel(/RATIONALE/i), "Ample assets, no near-term income need (fictional)."); },
    behaviour: async () => { await btn("Wait and do nothing"); await btn("A balance of steadiness and growth"); await btn("10 to 20%"); await btn("Held"); },
    riskAssessment: async () => { await btn("Moderate"); await fill(L().getByLabel(/RATIONALE/i), "Moderate willingness and ability; held through a past fall (fictional)."); },
    taxSensitivity: async () => btn("Moderate"),
    concentrations: async () => { for (const n of [0, 1, 2]) await btn("Reduce gradually", n); },
    securitiesToRetain: async () => btn("None"),
    restrictedInvestments: async () => btn("None"),
  };
  const answered = new Set();
  const current = () => new URL(page.url()).searchParams.get("q");
  const primary = async () => { const b = page.locator("[data-testid=guided-save-next]"); const label = (await b.innerText()).trim(); await click(b); M.primary += 1; await page.waitForTimeout(450); return label; };
  const markReviewed = async (q) => { const mr = page.locator(`${G} [data-testid=mark-reviewed-${q}]`); if ((await mr.count()) && (await mr.isEnabled())) { await click(mr); M.reviews += 1; return true; } return false; };
  const needed = async () => ((await L().locator("[data-testid=guided-missing]").count()) ? (await L().locator("[data-testid=guided-missing]").innerText()).trim() : "");

  // The guided loop for the primary and diligent policies. Primary: answer, then the primary button; review only when a
  // revisit says so. Diligent: answer, Mark reviewed when shown, then the primary button.
  async function guided(policy, limit = 60) {
    for (let i = 0; i < limit; i++) {
      if ((await L().getAttribute("data-done")) === "true") return true;
      const q = current();
      M.visits[q] = (M.visits[q] || 0) + 1;
      if (!answered.has(q) && ANSWER[q]) { await ANSWER[q](); answered.add(q); await page.waitForTimeout(250); }
      const need = await needed();
      if (policy === "diligent" || M.visits[q] > 1) await markReviewed(q);
      const label = await primary();
      M.sequence.push({ q, need: need.slice(0, 140), label, next: current() });
    }
    return false;
  }

  await click(page.locator("[data-testid=mode-guided]"));
  await page.waitForTimeout(900);
  await shot(page, "01-guided-start");

  if (POLICY === "probes") {
    // D1: Save & next leaves an unanswered and an unreviewed question and moves on.
    const q0 = current();
    await primary();
    const q1 = current();
    finding("D1a Save & next skips an unanswered required question", q1 !== q0, { from: q0, to: q1 });
    await ANSWER[q1](); answered.add(q1);
    const needQ1 = await needed();
    await primary();
    finding("D1b Save & next skips an answered but unreviewed question", current() !== q1, { from: q1, needed: needQ1, to: current() });
    // Walk forward with the primary button only, to the behaviour question.
    for (let i = 0; i < 12 && current() !== "behaviour"; i++) await primary();
    // D3: Mark reviewed succeeds while the question still needs information (1 of 4 decline answers).
    await btn("Wait and do nothing");
    const enabled = await page.locator(`${G} [data-testid=mark-reviewed-behaviour]`).isEnabled().catch(() => false);
    if (enabled) { await click(page.locator(`${G} [data-testid=mark-reviewed-behaviour]`)); M.reviews += 1; }
    await page.waitForTimeout(300);
    const after = await needed();
    const stored = await page.evaluate(() => { for (const k of Object.keys(localStorage)) { const v = localStorage.getItem(k) || ""; if (v.includes('"behaviour"') && v.includes("reviewedAt")) { const m = v.match(/"behaviour":\{[^}]*"review":\{[^}]*\}/); if (m) return m[0].slice(0, 200); } } return null; });
    finding("D3 Mark reviewed is accepted while required information is still missing", enabled && /isn't recorded/.test(after), { enabled, neededAfterReview: after, storedReview: stored });
    await shot(page, "02-behaviour-reviewed-incomplete");
    // Behaviour still needs three answers: complete it on the next visit.
    ANSWER.behaviour = async () => { await btn("A balance of steadiness and growth"); await btn("10 to 20%"); await btn("Held"); };
    answered.delete("behaviour");
    // Wrap-around: with open questions behind it, the last question's button still says Save & next and goes back.
    for (let i = 0; i < 12 && current() !== "restrictedInvestments"; i++) await primary();
    const lastLabel = (await page.locator("[data-testid=guided-save-next]").innerText()).trim();
    await primary();
    finding("D1c At the last question Save & next wraps back to an earlier open question", /next/i.test(lastLabel) && current() !== "restrictedInvestments", { lastQuestion: "restrictedInvestments", label: lastLabel, wentTo: current() });
    // D2: complete all but one question, then press Save & finish on the last open one without reviewing it.
    for (let i = 0; i < 60; i++) {
      const prog = (await page.locator("[data-testid=discovery-progress]").innerText()).split("\n")[0];
      if (/^11 of 12/.test(prog)) break;
      const q = current(); M.visits[q] = (M.visits[q] || 0) + 1;
      if (!answered.has(q) && ANSWER[q]) { await ANSWER[q](); answered.add(q); await page.waitForTimeout(250); }
      const prog2 = (await page.locator("[data-testid=discovery-progress]").innerText()).split("\n")[0];
      if (/^11 of 12/.test(prog2)) break;
      await markReviewed(q);
      const p3 = (await page.locator("[data-testid=discovery-progress]").innerText()).split("\n")[0];
      if (/^11 of 12/.test(p3)) break;
      await primary();
    }
    if (/complete/i.test(await needed())) await primary();
    const lastQ = current();
    if (!answered.has(lastQ) && ANSWER[lastQ]) { await ANSWER[lastQ](); answered.add(lastQ); await page.waitForTimeout(250); }
    const lastNeed = await needed();
    const finLabel = await primary();
    finding("D2 Save & finish keeps the advisor on an outstanding question", /finish/i.test(finLabel) && current() === lastQ && (await L().getAttribute("data-done")) !== "true", { pressedOn: lastQ, needed: lastNeed, label: finLabel, landedOn: current(), stillNeeded: await needed() });
    await shot(page, "03-after-save-and-finish");
    // Finish properly (diligent) so the edit probes start from complete discovery.
    const ok = await guided("diligent");
    note(`completed after probes: ${ok}`);
    await page.waitForTimeout(500);
    // D4: a concentrated position changed to Keep reopens Securities to retain.
    await click(page.locator("[data-testid=mode-full]"));
    await page.waitForTimeout(700);
    const sec = (q) => page.locator(`section[data-question="${q}"][data-prefix="dq"]`);
    const statusOf = async (q) => (await sec(q).innerText()).split("\n").slice(0, 4).join(" | ");
    if ((await page.locator("[data-testid=section-toggle-D]").getAttribute("aria-expanded")) !== "true") await click(page.locator("[data-testid=section-toggle-D]"));
    const retainBefore = await statusOf("securitiesToRetain");
    await click(sec("concentrations").getByRole("button", { name: "Keep", exact: true }).first());
    await page.waitForTimeout(400);
    const retainAfter = await statusOf("securitiesToRetain");
    const concAfter = await statusOf("concentrations");
    finding("D4 Keep on a concentrated position reopens Securities to retain", retainBefore !== retainAfter && /review|changed/i.test(retainAfter), { retainBefore, retainAfter, concentrationsAfter: concAfter });
    await sec("securitiesToRetain").scrollIntoViewIfNeeded();
    await shot(page, "04-keep-reopens-retain");
    // D6: what each review control would date now.
    const bulk = (await page.locator("[data-testid=record-review]").innerText()).trim();
    const sectionD = (await page.locator("[data-testid=review-section-D]").innerText()).trim();
    const outstandingNow = await page.locator("[data-testid=discovery-progress]").innerText();
    M.reviewControls = { bulk, sectionD, progress: outstandingNow.split("\n")[0] };
    note(`review controls: ${JSON.stringify(M.reviewControls)}`);
    // D5: editing the willingness rationale reopens the overall risk assessment as well.
    if ((await page.locator("[data-testid=section-toggle-C]").getAttribute("aria-expanded")) !== "true") await click(page.locator("[data-testid=section-toggle-C]"));
    const riskBefore = await statusOf("riskAssessment");
    const rat = sec("lossWillingness").getByLabel(/RATIONALE/i);
    await rat.fill((await rat.inputValue()) + " Confirmed again.");
    await rat.blur();
    await page.waitForTimeout(400);
    const riskAfter = await statusOf("riskAssessment");
    finding("D5 Editing a supporting answer invalidates the overall risk assessment", riskBefore !== riskAfter && /review|changed/i.test(riskAfter), { riskBefore, riskAfter });
    await sec("riskAssessment").scrollIntoViewIfNeeded();
    await shot(page, "05-risk-reopened");
    // D7: reload in guided mode with a list typed but not yet committed.
    await click(page.locator("[data-testid=mode-guided]"));
    await page.waitForTimeout(800);
    const qBefore = current();
    await page.reload({ waitUntil: "networkidle" });
    await page.waitForTimeout(1500);
    const qAfter = current();
    const focused = await page.evaluate(() => document.activeElement && (document.activeElement.id || document.activeElement.getAttribute("data-testid") || document.activeElement.tagName));
    finding("D7a Reload keeps the guided question in the address", qBefore === qAfter, { qBefore, qAfter, focusedAfterReload: focused });
    M.final = (await page.locator("[data-testid=discovery-progress]").innerText()).split("\n")[0];
  } else {
    const ok = await guided(POLICY);
    M.completed = ok;
    M.final = (await page.locator("[data-testid=discovery-progress]").innerText()).split("\n")[0];
    await shot(page, "09-end");
  }

  M.repeatVisits = Object.values(M.visits).reduce((n, v) => n + Math.max(0, v - 1), 0);
  M.questionsVisitedMoreThanOnce = Object.entries(M.visits).filter(([, v]) => v > 1).map(([q, v]) => `${q}×${v}`);
  fs.writeFileSync(path.join(DIR, `result-${TAG}-${POLICY}-${VP}.json`), JSON.stringify(M, null, 2));
  console.log(`[${VP}/${POLICY}] clicks=${M.clicks} fields=${M.fields} primary=${M.primary} reviews=${M.reviews} repeatVisits=${M.repeatVisits} final="${M.final}" errors=${M.errors.length}`);
  await browser.close();
}
main().catch((e) => { console.error(e); fs.writeFileSync(path.join(DIR, `result-${TAG}-${POLICY}-${VP}.json`), JSON.stringify({ ...M, crash: String(e.stack) }, null, 2)); process.exit(1); });
