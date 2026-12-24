// Copied from docs/evidence/ui-polish-pr5-2026-12-24/scripts/complete.cjs for PR 6: ORIGIN can be set, and STATE_OUT saves
// the browser storage at the end so sharing.cjs starts from the same fictional Okafor engagement. PR 5's own checks
// (8c) fail on a build without PR 5 and are not PR 6 evidence.
// UI polish PR 5 (8c) acceptance, adapted from the Workstream A journey (discovery-confirm-next-2026-12-20/scripts/after.cjs):
// completes the fictional Okafor discovery through Confirm & next, then counts the Prepare / Continue actions on Client
// goals (guided summary and full view), Client objectives (both views) and Proposal. Isolated *.localhost origin.
// usage: node complete.cjs <desktop|phone> <port> <statementsDir> <outDir>
const { chromium, devices } = require("playwright");
const fs = require("node:fs");
const path = require("node:path");

const VP = process.argv[2] === "phone" ? "phone" : "desktop";
const PORT = process.argv[3] || "3932";
const SCEN = "fresh";
const TAG = "pr5";
const ORIGIN = process.env.ORIGIN || `http://pr5-complete-${VP}.localhost:${PORT}`;
const INPUT = process.argv[4];
const DIR = process.argv[5] || __dirname;
const SHOTS = path.join(DIR, "shots");
const ctxOpts = VP === "phone" ? { ...devices["iPhone 13"] } : { viewport: { width: 1440, height: 900 } };

const M = { viewport: VP, scenario: SCEN, tag: TAG, origin: ORIGIN, clicks: 0, fields: 0, reviews: 0, primary: 0, markReviewed: 0, visits: {}, sequence: [], checks: [], errors: [], notes: [] };
const check = (id, pass, detail) => { M.checks.push({ id, pass, detail }); console.log(`[${VP}/${SCEN}] ${pass ? "PASS" : "FAIL"} ${id} ${JSON.stringify(detail ?? {}).slice(0, 360)}`); };
const note = (t) => { M.notes.push(t); console.log(`[${VP}/${SCEN}] ${t}`); };
const shot = (page, name) => page.screenshot({ path: path.join(SHOTS, `${TAG}-${SCEN}-${VP}-${name}.png`), fullPage: false });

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
    await page.setInputFiles("[data-testid=statement-file]", path.join(INPUT, f));
    await page.waitForSelector("[data-testid=commit-statement]", { timeout: 20000 });
    await page.click("[data-testid=confirm-statement-values]");
    await page.click("[data-testid=commit-statement]");
    await page.waitForTimeout(1200);
  }
  await page.click("[data-testid=continue-to-goals]");
  await page.waitForURL(/onboarding\/goals/);
  await page.waitForTimeout(900);
  const progress = async () => (await page.locator("[data-testid=discovery-progress]").innerText()).split("\n")[0];
  note(`start: ${await progress()}`);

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
  const done = async () => (await L().getAttribute("data-done")) === "true";
  const label = async () => (await page.locator("[data-testid=guided-confirm]").innerText()).trim();
  const notYet = async () => ((await page.locator("[data-testid=guided-not-yet]").count()) ? (await page.locator("[data-testid=guided-not-yet]").innerText()).trim() : "");
  const focusedQuestion = () => page.evaluate(() => { const a = document.activeElement; return { id: a?.id || a?.tagName, q: a?.closest?.("section[data-question]")?.getAttribute("data-question") ?? null }; });
  const confirm = async () => {
    const before = await progress();
    const l = await label();
    await click(page.locator("[data-testid=guided-confirm]"));
    M.primary += 1;
    await page.waitForTimeout(450);
    const after = (await page.locator("[data-testid=discovery-progress]").innerText()).split("\n")[0];
    if (after !== before) M.reviews += 1;
    return l;
  };
  const hasFinishWhileOpen = async () => /finish/i.test(await label()) && !/^11 of 12/.test(await progress());

  // The guided loop: answer the question on screen, then Confirm & next. Nothing else.
  async function guided(limit = 40, stopAt) {
    for (let i = 0; i < limit; i++) {
      if (await done()) return true;
      const q = current();
      if (stopAt && stopAt(q)) return false;
      M.visits[q] = (M.visits[q] || 0) + 1;
      if (!answered.has(q) && ANSWER[q]) { await ANSWER[q](); answered.add(q); await page.waitForTimeout(250); }
      if (await hasFinishWhileOpen()) check("never a finish label while required work remains", false, { q, label: await label(), progress: await progress() });
      if ((await L().locator("[data-testid^=mark-reviewed-]").count()) > 0) check("no Mark reviewed on the guided step", false, { q });
      const l = await confirm();
      M.sequence.push({ q, label: l, next: current(), notYet: (await notYet()).slice(0, 160) });
    }
    return done();
  }

  await click(page.locator("[data-testid=mode-guided]"));
  await page.waitForTimeout(900);
  await shot(page, "01-guided-start");

  if (SCEN === "probes") {
    // D1a: Confirm & next on an unanswered question stays, says what is missing and focuses the question's field.
    const q0 = current();
    await confirm();
    const f0 = await focusedQuestion();
    check("D1a an unanswered question is not skipped", current() === q0 && /Not confirmed yet/.test(await notYet()) && f0.q === q0, { q: q0, now: current(), notYet: await notYet(), focus: f0 });
    await shot(page, "02-unanswered-not-confirmed");
    await ANSWER[q0](); answered.add(q0);
    await confirm();
    check("D1b answering then Confirm & next records the review and advances", current() !== q0 && /^1 of 12/.test(await progress()), { from: q0, to: current(), progress: await progress() });
    // Walk to behaviour with Confirm & next only (each question answered first).
    await guided(20, (q) => q === "behaviour");
    // D3: one of four decline answers: not confirmed, nothing recorded, focus on the behaviour editor.
    const before = await progress();
    await btn("Wait and do nothing");
    await confirm();
    const f3 = await focusedQuestion();
    const stored = await page.evaluate(() => { for (const k of Object.keys(localStorage)) { const v = localStorage.getItem(k) || ""; const m = v.match(/"behaviour":\{[^{}]*("review":\{[^}]*\})?/); if (m && v.includes('"behaviour":{')) return m[1] ?? null; } return null; });
    check("D3 an incomplete answer is not reviewed", current() === "behaviour" && /isn't recorded/.test(await notYet()) && (await progress()) === before && !stored && f3.q === "behaviour", { notYet: await notYet(), progress: await progress(), storedReview: stored, focus: f3 });
    await shot(page, "03-behaviour-incomplete");
    // D6: in the full questionnaire, Mark reviewed and the bulk and section reviews follow the same rule.
    await click(page.locator("[data-testid=mode-full]"));
    await page.waitForTimeout(700);
    if ((await page.locator("[data-testid=section-toggle-C]").getAttribute("aria-expanded")) !== "true") await click(page.locator("[data-testid=section-toggle-C]"));
    const mr = page.locator("section[data-question=behaviour][data-prefix=dq] [data-testid=mark-reviewed-behaviour]");
    const mrDisabled = (await mr.count()) ? await mr.isDisabled() : null;
    const help = (await mr.count()) ? await page.locator("#dq-behaviour-review-help").innerText() : "";
    const bulk = (await page.locator("[data-testid=record-review]").count()) ? (await page.locator("[data-testid=record-review]").innerText()).trim() : "(none)";
    const secC = (await page.locator("[data-testid=review-section-C]").count()) ? (await page.locator("[data-testid=review-section-C]").innerText()).trim() : "(none)";
    check("D6 individual, section and bulk review share the rule", mrDisabled === true && /Not yet/.test(help), { markReviewedDisabled: mrDisabled, help, bulk, sectionC: secC });
    await page.locator("section[data-question=behaviour][data-prefix=dq]").scrollIntoViewIfNeeded();
    await shot(page, "04-full-mode-same-rule");
    await click(page.locator("[data-testid=mode-guided]"));
    await page.waitForTimeout(800);
    // Finish behaviour, then the rest, with Confirm & next only.
    ANSWER.behaviour = async () => { await btn("A balance of steadiness and growth"); await btn("10 to 20%"); await btn("Held"); };
    answered.delete("behaviour");
    for (let i = 0; i < 8 && current() !== "behaviour"; i++) await click(page.locator("[data-testid=guided-skip]"));
    const ok = await guided();
    check("D2 finishes on the summary, not on an open question", ok, { final: await progress() });
    await shot(page, "05-summary");
    // Edits to reviewed answers, D4: Keep on a concentrated position, explained, then two confirmations.
    await click(page.locator("[data-testid=guided-edit-concentrations]"));
    await page.waitForTimeout(600);
    await btn("Keep", 0);
    const l4 = await label();
    await confirm();
    const why4 = (await L().locator("[data-testid=guided-why]").count()) ? await L().locator("[data-testid=guided-why]").innerText() : "";
    check("D4 Keep reopens Securities to retain, with the reason", current() === "securitiesToRetain" && /Keep for/.test(why4), { label: l4, now: current(), why: why4 });
    await shot(page, "06-keep-explained");
    const l4b = await confirm();
    check("D4 one more confirmation completes discovery", await done(), { label: l4b });
    // D5: a changed willingness rationale reopens the risk assessment, explained.
    await click(page.locator("[data-testid=guided-edit-lossWillingness]"));
    await page.waitForTimeout(600);
    const rat = L().getByLabel(/RATIONALE/i);
    await fill(rat, (await rat.inputValue()) + " Confirmed again.");
    await confirm();
    const why5 = (await L().locator("[data-testid=guided-why]").count()) ? await L().locator("[data-testid=guided-why]").innerText() : "";
    check("D5 the risk assessment says which supporting answer changed", current() === "riskAssessment" && /Willingness/i.test(why5), { now: current(), why: why5 });
    await shot(page, "07-risk-explained");
    await confirm();
    check("D5 one more confirmation completes discovery", await done(), {});
    // A plain edit from the summary: change the horizon and confirm.
    await click(page.locator("[data-testid=guided-edit-timeHorizon]"));
    await page.waitForTimeout(600);
    await fill(L().getByLabel("YEARS"), "14");
    const l7 = await label();
    await confirm();
    const summary = await L().locator("[data-testid=guided-summary]").innerText();
    check("an edited answer from the summary is confirmed once", (await done()) && /14 years/.test(summary) && /finish/i.test(l7), { label: l7 });
  } else if (SCEN === "resume") {
    // Interrupted and resumed: reload mid-way, then leave for another screen and come back.
    await guided(40, (q) => q === "lossWillingness");
    await ANSWER.lossWillingness(); answered.add("lossWillingness");
    const p1 = await progress();
    await page.reload({ waitUntil: "networkidle" });
    await page.waitForTimeout(1500);
    const f = await focusedQuestion();
    const kept = await L().getByLabel(/RATIONALE/i).inputValue();
    check("D7 reload keeps the question, the typed answer and the progress; focus lands on the question", current() === "lossWillingness" && (await progress()) === p1 && /moderate fall/.test(kept), { q: current(), progress: await progress(), focus: f });
    await shot(page, "02-after-reload");
    await confirm();
    const resumeAt = current();
    await page.goto(ORIGIN + "/clients", { waitUntil: "networkidle" });
    await page.waitForTimeout(800);
    await page.goBack({ waitUntil: "networkidle" });
    await page.waitForTimeout(1500);
    check("leaving and returning resumes at the same question", current() === resumeAt && (await L().count()) === 1, { resumeAt, now: current(), progress: await progress() });
    const ok = await guided();
    check("resumed completion reaches the summary", ok, { final: await progress() });
  } else {
    const ok = await guided();
    check("fresh completion reaches the summary", ok, { final: await progress() });
  }

  if (await done()) {
    await shot(page, "08-summary");
    const summary = await L().locator("[data-testid=guided-summary]").innerText();
    check("the summary lists every required answer", (summary.match(/Reviewed/g) || []).length === 12, { reviewedRows: (summary.match(/Reviewed/g) || []).length });
    // PR 5 (8c): count the stage actions on each screen once discovery is complete.
    const ACT = /prepare.*with claude|continue to proposal|draft a preliminary/i;
    const acts = () => page.evaluate((src) => {
      const re = new RegExp(src, "i");
      const vis = (e) => !!(e.offsetWidth || e.offsetHeight || e.getClientRects().length);
      return [...document.querySelectorAll("a,button")].filter((e) => vis(e) && re.test(e.innerText)).map((e) => e.innerText.trim().split("\n")[0]);
    }, ACT.source);
    const counted = async (where) => {
      const a = await acts();
      const prepare = a.filter((t) => /prepare.*with claude|continue to proposal/i.test(t));
      check(`8c ${where}: one Prepare or Continue action`, prepare.length === 1, { actions: a });
      return a;
    };
    await counted("Client goals, guided summary");
    await page.screenshot({ path: path.join(SHOTS, `complete-${VP}-goals-summary.png`), fullPage: false });
    await click(page.locator("[data-testid=mode-full]"));
    await page.waitForTimeout(600);
    await counted("Client goals, full view");
    await page.goto(ORIGIN + "/client-objectives", { waitUntil: "networkidle" });
    await page.waitForTimeout(1200);
    await counted("Client objectives, full view");
    await click(page.locator("[data-testid=mode-guided]"));
    await page.waitForTimeout(800);
    await counted("Client objectives, guided summary");
    await page.goto(ORIGIN + "/onboarding/goals", { waitUntil: "networkidle" });
    await page.waitForTimeout(1200);
    await click(page.locator("[data-testid=mode-guided]"));
    await page.waitForTimeout(800);
    await click(L().locator("[data-testid=guided-continue]"));
    await page.waitForURL(/engagement\/proposal/, { timeout: 15000 }).catch(() => {});
    check("Continue goes to Proposal", /engagement\/proposal/.test(page.url()), { url: page.url().replace(ORIGIN, "") });
    await page.waitForTimeout(1500);
    const pa = await page.evaluate(() => [...document.querySelectorAll("a,button")].filter((e) => (e.offsetWidth || e.offsetHeight) && /^prepare with claude/i.test(e.innerText.trim())).length);
    const unresolvedLinks = await page.locator('[data-testid=proposal-unresolved] a[href*="#prepare"]').count();
    check("8c Proposal: one Prepare with Claude, no link back to it under Still to resolve", pa === 1 && unresolvedLinks === 0, { prepare: pa, unresolvedLinks });
    await page.screenshot({ path: path.join(SHOTS, `complete-${VP}-proposal.png`), fullPage: false });
  }
  M.final = SCEN;
  M.repeatVisits = Object.values(M.visits).reduce((n, v) => n + Math.max(0, v - 1), 0);
  M.questionsVisitedMoreThanOnce = Object.entries(M.visits).filter(([, v]) => v > 1).map(([q, v]) => `${q}×${v}`);
  M.failed = M.checks.filter((c) => !c.pass).length;
  fs.writeFileSync(path.join(DIR, `result-${TAG}-${SCEN}-${VP}.json`), JSON.stringify(M, null, 2));
  console.log(`[${VP}/${SCEN}] clicks=${M.clicks} fields=${M.fields} primary=${M.primary} reviews=${M.reviews} repeatVisits=${M.repeatVisits} checks=${M.checks.length} failed=${M.failed} errors=${M.errors.length}`);
  // PR 6: keep this browser's storage (the fictional Okafor workspace) for sharing.cjs.
  if (process.env.STATE_OUT) await ctx.storageState({ path: process.env.STATE_OUT });
  await browser.close();
  if (M.failed) process.exitCode = 1;
}
main().catch((e) => { console.error(e); fs.writeFileSync(path.join(DIR, `result-${TAG}-${SCEN}-${VP}.json`), JSON.stringify({ ...M, crash: String(e.stack) }, null, 2)); process.exit(1); });
