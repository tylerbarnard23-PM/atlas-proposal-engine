// Codex P2 on #178, browser probe: two tabs of one workspace (one browser context, shared localStorage). Tab B presses a
// review control; while the button is held down (after pointerdown, before click), tab A saves a change. The review
// must not date what B never saw, must say what changed, and one more press must then complete it.
// Fictional Okafor data, isolated *.localhost origin, driven only through the advisor's screens.
// usage: node twotab.cjs <desktop|phone> <port> [tag]
const { chromium, devices } = require("playwright");
const fs = require("node:fs");
const path = require("node:path");

const VP = process.argv[2] === "phone" ? "phone" : "desktop";
const PORT = process.argv[3] || "3932";
const TAG = process.argv[4] || "a5";
const ORIGIN = `http://cn-${TAG}-twotab-${VP}.localhost:${PORT}`;
const DIR = __dirname;
const SHOTS = path.join(DIR, "shots");
const ctxOpts = VP === "phone" ? { ...devices["iPhone 13"] } : { viewport: { width: 1440, height: 900 } };
const M = { viewport: VP, scenario: "twotab", tag: TAG, origin: ORIGIN, checks: [], errors: [], notes: [] };
const check = (id, pass, detail) => { M.checks.push({ id, pass, detail }); console.log(`[${VP}/twotab] ${pass ? "PASS" : "FAIL"} ${id} ${JSON.stringify(detail ?? {}).slice(0, 400)}`); };
const shot = (page, name) => page.screenshot({ path: path.join(SHOTS, `${TAG}-twotab-${VP}-${name}.png`), fullPage: false });

async function main() {
  const browser = await chromium.launch();
  const ctx = await browser.newContext(ctxOpts);
  const A = await ctx.newPage();
  for (const p of [A]) { p.on("console", (m) => m.type() === "error" && M.errors.push(m.text().slice(0, 300))); p.on("pageerror", (e) => M.errors.push(String(e.message).slice(0, 300))); }

  // Tab A: statement import, then guided discovery up to Securities to retain.
  await A.goto(ORIGIN + "/clients", { waitUntil: "networkidle" });
  await A.waitForTimeout(800);
  await A.click("[data-testid=clients-upload]");
  await A.waitForURL(/onboarding/);
  await A.waitForTimeout(800);
  await A.fill("[data-testid=household-name]", "Okafor Household (fictional)");
  await A.fill("[data-testid=client-name]", "Daniel & Priya Okafor (fictional)");
  for (const [i, f] of ["okafor-brokerage.pdf", "okafor-ira.pdf"].entries()) {
    if (i > 0) await A.click("[data-testid=add-another-statement]");
    await A.setInputFiles("[data-testid=statement-file]", path.join(DIR, "input", f));
    await A.waitForSelector("[data-testid=commit-statement]", { timeout: 20000 });
    await A.click("[data-testid=confirm-statement-values]");
    await A.click("[data-testid=commit-statement]");
    await A.waitForTimeout(1200);
  }
  await A.click("[data-testid=continue-to-goals]");
  await A.waitForURL(/onboarding\/goals/);
  await A.waitForTimeout(900);
  const G = (p) => p.locator("[data-testid=discovery-guided]");
  const btn = async (p, t, n = 0) => { await G(p).getByRole("button", { name: t, exact: true }).nth(n).click(); await p.waitForTimeout(150); };
  const ANSWER = {
    objectives: (p) => btn(p, "Preserve wealth"),
    timeHorizon: (p) => G(p).getByLabel("YEARS").fill("12"),
    income: (p) => btn(p, "No income needed"),
    liquidity: async (p) => { await btn(p, "Planned withdrawal"); await G(p).getByLabel("AMOUNT (IF KNOWN)").fill("250000"); await G(p).getByLabel("CURRENCY").selectOption("USD"); await btn(p, "Within 1 year"); },
    lossWillingness: async (p) => { await btn(p, "Moderate"); await G(p).getByLabel(/RATIONALE/i).fill("Accepts a moderate fall; stated in the meeting (fictional)."); },
    lossAbility: async (p) => { await btn(p, "Moderate"); await G(p).getByLabel(/RATIONALE/i).fill("Ample assets, no near-term income need (fictional)."); },
    behaviour: async (p) => { await btn(p, "Wait and do nothing"); await btn(p, "A balance of steadiness and growth"); await btn(p, "10 to 20%"); await btn(p, "Held"); },
    riskAssessment: async (p) => { await btn(p, "Moderate"); await G(p).getByLabel(/RATIONALE/i).fill("Moderate willingness and ability; held through a past fall (fictional)."); },
    taxSensitivity: (p) => btn(p, "Moderate"),
    concentrations: async (p) => { for (const n of [0, 1, 2]) await btn(p, "Reduce gradually", n); },
    restrictedInvestments: (p) => btn(p, "None"),
  };
  const q = (p) => new URL(p.url()).searchParams.get("q");
  const progress = async (p) => (await p.locator("[data-testid=discovery-progress]").innerText()).split("\n")[0];
  await A.click("[data-testid=mode-guided]");
  await A.waitForTimeout(900);
  for (let i = 0; i < 20 && q(A) !== "securitiesToRetain"; i++) {
    const at = q(A);
    if (ANSWER[at]) await ANSWER[at](A);
    await A.waitForTimeout(250);
    await A.click("[data-testid=guided-confirm]");
    await A.waitForTimeout(450);
  }
  // An answer on file in both tabs, so the clarification is shown: A records MSFT.
  const listA = G(A).locator("#dq-securitiesToRetain-list");
  await listA.fill("MSFT");
  await listA.press("Enter");
  await A.waitForTimeout(400);

  // Tab B opens the same step and shows what A saved.
  const B = await ctx.newPage();
  B.on("console", (m) => m.type() === "error" && M.errors.push(m.text().slice(0, 300)));
  B.on("pageerror", (e) => M.errors.push(String(e.message).slice(0, 300)));
  await B.goto(A.url(), { waitUntil: "networkidle" });
  await B.waitForTimeout(1500);
  check("B shows the step A is on", q(B) === "securitiesToRetain" && (await G(B).locator("#dq-securitiesToRetain-list").inputValue()) === "MSFT", { q: q(B) });

  /** Hold B's button down, let A save while it is held, then release (the click). */
  async function pressWhileOtherTabSaves(locator, otherTabSaves) {
    if (!(await locator.isEnabled({ timeout: 3000 }).catch(() => false))) { M.notes.push("control not enabled, press skipped"); await otherTabSaves(); return; }
    await locator.scrollIntoViewIfNeeded();
    const box = await locator.boundingBox();
    await B.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await B.mouse.down();
    await B.waitForTimeout(200);
    await otherTabSaves();
    await A.waitForTimeout(250);
    await B.waitForTimeout(600); // B adopts A's save (storage event) while the button is held
    await B.mouse.up();
    await B.waitForTimeout(600);
  }
  const stored = () => B.evaluate(() => {
    for (const k of Object.keys(localStorage)) {
      try { const v = JSON.parse(localStorage.getItem(k) || ""); const a = v?.state?.client?.discovery?.answers; if (a) return a; } catch {}
    }
    return null;
  });

  // 1. Confirm & next with B's own list still being typed, while A changes the clarification.
  const listB = G(B).locator("#dq-securitiesToRetain-list");
  await listB.fill("MSFT, AAPL");
  const p0 = await progress(B);
  await pressWhileOtherTabSaves(B.locator("[data-testid=guided-confirm]"), async () => {
    await G(A).locator("#dq-securitiesToRetain-note").fill("Changed in the other tab (fictional).");
  });
  let ans = await stored();
  const notYet = (await B.locator("[data-testid=guided-not-yet]").count()) ? (await B.locator("[data-testid=guided-not-yet]").innerText()).trim() : "";
  check("1 guided: not confirmed, stays, names the clarification, keeps B's list", q(B) === "securitiesToRetain" && /clarification changed in another tab/i.test(notYet) && /Check it, then confirm again/.test(notYet) && !ans?.securitiesToRetain?.review && JSON.stringify(ans?.securitiesToRetain) .includes("Changed in the other tab") && (await progress(B)) === p0, { notYet, progress: await progress(B), review: ans?.securitiesToRetain?.review ?? null });
  const client = await B.evaluate(() => { for (const k of Object.keys(localStorage)) { try { const v = JSON.parse(localStorage.getItem(k) || ""); if (v?.state?.client?.discovery) return v.state.client; } catch {} } return null; });
  const shownList = (await listB.count()) ? await listB.inputValue() : "(B moved on to the next question)";
  check("1 guided: B's pending list was recorded", JSON.stringify(client).includes('"MSFT","AAPL"'), { list: shownList });
  await shot(B, "01-guided-changed");
  if (q(B) === "securitiesToRetain") { await B.click("[data-testid=guided-confirm]"); await B.waitForTimeout(600); }
  ans = await stored();
  check("1 guided: one more press confirms what is now shown and moves on", q(B) !== "securitiesToRetain" && !!ans?.securitiesToRetain?.review, { now: q(B), progress: await progress(B) });

  // Both tabs to the full questionnaire; finish the last required answer in B so every section is reviewable.
  if (q(B) === "restrictedInvestments") { await ANSWER.restrictedInvestments(B); await B.click("[data-testid=guided-confirm]"); await B.waitForTimeout(600); }
  for (const p of [A, B]) { await p.click("[data-testid=mode-full]"); await p.waitForTimeout(800); }
  const sectionOf = (p, id) => p.locator(`section[data-question=${id}][data-prefix=dq]`).evaluate((el) => el.closest("section[data-section]").getAttribute("data-section"));
  const open = async (p, id) => {
    const s = await sectionOf(p, id);
    const t = p.locator(`[data-testid=section-toggle-${s}]`);
    if ((await t.getAttribute("aria-expanded")) !== "true") { await t.click(); await p.waitForTimeout(300); }
    return s;
  };
  const years = (p) => p.locator("section[data-question=timeHorizon][data-prefix=dq]").getByLabel("YEARS");
  const status = (a, id) => (a?.[id]?.review ? "has review" : "no review");
  const reviewedHash = (a, id) => a?.[id]?.review?.answerHash ?? null;
  const sA = await open(A, "timeHorizon");
  await open(B, "timeHorizon");

  // 2. Mark reviewed (individual), while A changes the answer again.
  await years(A).fill("13");
  await A.waitForTimeout(500);
  await B.waitForTimeout(600);
  const before2 = reviewedHash(await stored(), "timeHorizon");
  await pressWhileOtherTabSaves(B.locator("[data-testid=mark-reviewed-timeHorizon]"), () => years(A).fill("14"));
  ans = await stored();
  const msg2 = (await B.locator("[data-testid=review-changed-timeHorizon]").count()) ? await B.locator("[data-testid=review-changed-timeHorizon]").innerText() : "";
  check("2 individual: not reviewed, says the answer changed", reviewedHash(ans, "timeHorizon") === before2 && /the answer changed in another tab/i.test(msg2), { msg: msg2, years: await years(B).inputValue() });
  await shot(B, "02-mark-reviewed-changed");
  if (await B.locator("[data-testid=mark-reviewed-timeHorizon]").isEnabled().catch(() => false)) await B.locator("[data-testid=mark-reviewed-timeHorizon]").click();
  await B.waitForTimeout(500);
  check("2 individual: one more press reviews what is shown", reviewedHash(await stored(), "timeHorizon") !== before2 && (await B.locator("[data-testid=review-changed-timeHorizon]").count()) === 0, {});

  // 3. Review section, while A changes an answer in it.
  await years(A).fill("15");
  await A.waitForTimeout(500);
  await B.waitForTimeout(600);
  const before3 = reviewedHash(await stored(), "timeHorizon");
  await pressWhileOtherTabSaves(B.locator(`[data-testid=review-section-${sA}]`), () => years(A).fill("16"));
  ans = await stored();
  const msg3 = (await B.locator(`[data-testid=review-section-changed-${sA}]`).count()) ? await B.locator(`[data-testid=review-section-changed-${sA}]`).innerText() : "";
  check("3 section: the changed answer isn't reviewed, the message names it", reviewedHash(ans, "timeHorizon") === before3 && /changed in another tab/i.test(msg3), { msg: msg3 });
  await shot(B, "03-section-changed");

  // 4. Review all ready answers, while A changes the answer again.
  await pressWhileOtherTabSaves(B.locator("[data-testid=record-review]"), () => years(A).fill("17"));
  ans = await stored();
  const msg4 = (await B.locator("[data-testid=record-review-changed]").count()) ? await B.locator("[data-testid=record-review-changed]").innerText() : "";
  check("4 bulk: the changed answer isn't reviewed, the message names it", reviewedHash(ans, "timeHorizon") === before3 && /changed in another tab/i.test(msg4), { msg: msg4 });
  await shot(B, "04-bulk-changed");
  if (await B.locator("[data-testid=record-review]").isEnabled().catch(() => false)) await B.locator("[data-testid=record-review]").click();
  await B.waitForTimeout(500);
  check("4 bulk: one more press reviews what is shown", reviewedHash(await stored(), "timeHorizon") !== before3, {});

  // 5. Mark reviewed on the overall risk assessment while A changes the willingness rationale it rests on.
  await open(A, "lossWillingness");
  await open(B, "riskAssessment");
  const rationale = A.locator("section[data-question=lossWillingness][data-prefix=dq]").getByLabel(/RATIONALE/i);
  await rationale.fill((await rationale.inputValue()) + " Confirmed again.");
  await A.waitForTimeout(500);
  await B.waitForTimeout(600);
  const before5 = reviewedHash(await stored(), "riskAssessment");
  await pressWhileOtherTabSaves(B.locator("[data-testid=mark-reviewed-riskAssessment]"), async () => rationale.fill((await rationale.inputValue()) + " And again."));
  ans = await stored();
  const msg5 = (await B.locator("[data-testid=review-changed-riskAssessment]").count()) ? await B.locator("[data-testid=review-changed-riskAssessment]").innerText() : "";
  check("5 risk dependency: not reviewed, names the supporting answer", reviewedHash(ans, "riskAssessment") === before5 && /Willingness to accept losses changed in another tab/.test(msg5) && /rests on it/.test(msg5), { msg: msg5 });
  await shot(B, "05-risk-dependency-changed");

  // 6. One tab only (Codex P2 on bbdc0f9): Review all ready answers with the advisor's own list edit still being typed.
  // The list is on file but not yet reviewed, so the bulk control covers it; the advisor adds a ticker and presses the
  // button straight away (a real click: the press blurs the field, which commits the edit). Nobody else changed anything,
  // so it must review the list as typed, first time, with no "changed in another tab" message.
  await open(B, "securitiesToRetain");
  const listFull = B.locator("#dq-securitiesToRetain-list");
  await listFull.fill("MSFT, NVDA");
  await listFull.press("Enter");
  await B.waitForTimeout(600);
  const before6 = await stored();
  await listFull.fill("MSFT, NVDA, AAPL");
  await B.locator("[data-testid=record-review]").click();
  await B.waitForTimeout(800);
  ans = await stored();
  const msg6 = (await B.locator("[data-testid=record-review-changed]").count()) ? await B.locator("[data-testid=record-review-changed]").innerText() : "";
  const client6 = await B.evaluate(() => { for (const k of Object.keys(localStorage)) { const v = localStorage.getItem(k) || ""; if (v.includes('"discovery"')) return v; } return ""; });
  check("6 single tab: bulk review with the advisor's own list edit pending reviews it first time, with no false message", !!reviewedHash(ans, "securitiesToRetain") && reviewedHash(ans, "securitiesToRetain") !== reviewedHash(before6, "securitiesToRetain") && msg6 === "" && /AAPL/.test(client6), { msg: msg6, newReview: reviewedHash(ans, "securitiesToRetain") !== reviewedHash(before6, "securitiesToRetain") });
  await shot(B, "06-bulk-own-pending-edit");

  // 7 and 8 (Codex P2 on 2f2f5c9): the list is already reviewed and the advisor edits it in place, then presses a review
  // control that covers another ready answer. Which answers to review must come from what is displayed (the edit
  // included), not from the saved statuses, so the edited list is reviewed on the same press as the other answer.
  const qSec = (id) => B.locator(`section[data-question=${id}][data-prefix=dq]`);
  const listBadge = async () => ((await qSec("securitiesToRetain").innerText()).match(/Reviewed|Changed since review|Recorded · not reviewed/) || [""])[0];
  const msgOf = async (tid) => ((await B.locator(`[data-testid=${tid}]`).count()) ? await B.locator(`[data-testid=${tid}]`).innerText() : "");

  // 7. Review all ready answers: Time horizon is ready (changed), and the reviewed list is being edited.
  await open(B, "timeHorizon");
  await years(B).fill("19");
  await years(B).press("Tab");
  await B.waitForTimeout(600);
  const stale7 = (await B.locator("[data-testid^=review-section-changed-], [data-testid=record-review-changed], [data-testid^=review-changed-]").allInnerTexts()).filter((t) => /another tab/.test(t));
  check("7 an earlier \"changed in another tab\" message doesn't reappear after the advisor's own edit", stale7.length === 0, { stale: stale7 });
  await open(B, "securitiesToRetain");
  const before7 = await stored();
  await listFull.fill("MSFT, NVDA, AAPL, GOOG");
  await B.locator("[data-testid=record-review]").click();
  await B.waitForTimeout(800);
  ans = await stored();
  const badge7 = await listBadge();
  const msg7 = await msgOf("record-review-changed");
  check("7 bulk: an edited, already-reviewed list is reviewed on the same press as the other ready answer", reviewedHash(ans, "securitiesToRetain") !== reviewedHash(before7, "securitiesToRetain") && reviewedHash(ans, "timeHorizon") !== reviewedHash(before7, "timeHorizon") && badge7 === "Reviewed" && msg7 === "", { badge: badge7, msg: msg7, listReviewed: reviewedHash(ans, "securitiesToRetain") !== reviewedHash(before7, "securitiesToRetain"), yearsReviewed: reviewedHash(ans, "timeHorizon") !== reviewedHash(before7, "timeHorizon") });
  await shot(B, "07-bulk-edited-reviewed-list");

  // 8. Review section (Tax and holdings): Tax sensitivity is ready (changed), and the reviewed list is being edited.
  const sD = await open(B, "taxSensitivity");
  // Independent of case 7: start from a reviewed list.
  if ((await listBadge()) !== "Reviewed") { await B.locator("[data-testid=mark-reviewed-securitiesToRetain]").click(); await B.waitForTimeout(600); }
  await qSec("taxSensitivity").getByRole("button", { name: "High", exact: true }).click();
  await B.waitForTimeout(600);
  const before8 = await stored();
  await listFull.fill("MSFT, NVDA, AAPL, GOOG, AMZN");
  await B.locator(`[data-testid=review-section-${sD}]`).click();
  await B.waitForTimeout(800);
  ans = await stored();
  const badge8 = await listBadge();
  const msg8 = await msgOf(`review-section-changed-${sD}`);
  check("8 section: an edited, already-reviewed list is reviewed on the same press as the other ready answer", reviewedHash(ans, "securitiesToRetain") !== reviewedHash(before8, "securitiesToRetain") && reviewedHash(ans, "taxSensitivity") !== reviewedHash(before8, "taxSensitivity") && badge8 === "Reviewed" && msg8 === "", { badge: badge8, msg: msg8, listReviewed: reviewedHash(ans, "securitiesToRetain") !== reviewedHash(before8, "securitiesToRetain"), taxReviewed: reviewedHash(ans, "taxSensitivity") !== reviewedHash(before8, "taxSensitivity") });
  await shot(B, "08-section-edited-reviewed-list");

  check("no console or page errors", M.errors.length === 0, { errors: M.errors.slice(0, 3) });
  fs.writeFileSync(path.join(DIR, `result-${TAG}-twotab-${VP}.json`), JSON.stringify(M, null, 2));
  await browser.close();
  if (M.checks.some((c) => !c.pass)) process.exitCode = 1;
}
main().catch((e) => { console.error(e); process.exit(2); });
