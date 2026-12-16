// Discovery guidance: shared steps for the fictional Okafor household, usable on the released build and on this branch.
// Questions inside a collapsed section (this branch) are expanded first; on the released build every section is open.
const path = require("path");
const L = require("../proposal-stage-2026-12-13/lib.cjs");

const O = L.O;
const STATEMENTS = path.join(__dirname, "..", "statement-first-onboarding-2026-12-08", "statements");
const QUARTZLINE = path.join(__dirname, "..", "okafor-acceptance-2026-12-15", "statements", "okafor-individual-quartzline-2026-11-30.pdf");
const squash = (t) => String(t ?? "").replace(/\s+/g, " ").trim();

const q = (page, id) => page.locator(`section[data-question="${id}"]`).first();
/** Opens the questionnaire section holding a question when it is collapsed (this branch only). */
async function reveal(page, id) {
  const sec = q(page, id);
  if (await sec.isVisible().catch(() => false)) return sec;
  const letter = await page.evaluate((qid) => {
    const el = document.querySelector(`section[data-question="${qid}"]`);
    return el?.closest("section[data-section]")?.getAttribute("data-section") ?? null;
  }, id);
  if (letter) {
    const t = page.getByTestId(`section-toggle-${letter}`);
    if ((await t.getAttribute("aria-expanded")) === "false") await t.click();
  }
  await sec.waitFor({ state: "visible" });
  return sec;
}
async function choose(page, id, name) {
  const sec = await reveal(page, id);
  await sec.getByRole("button", { name, exact: true }).first().click();
}

/** Statement upload for the Okafor household, then the goals step. */
async function onboard(page) {
  await page.goto(`${O}/clients`, { waitUntil: "networkidle" });
  await page.getByTestId("clients-upload").first().click();
  await page.waitForURL((u) => u.pathname === "/onboarding");
  await page.getByTestId("household-name").fill("Okafor Household");
  await page.getByTestId("client-name").fill("Daniel & Priya Okafor (fictional)");
  await page.getByTestId("statement-file").setInputFiles(path.join(STATEMENTS, "okafor-consolidated-2026-11-30.pdf"));
  await page.getByTestId("statement-review").waitFor();
  await page.getByTestId("commit-statement").click();
  await page.getByTestId("statement-added").waitFor();
  await page.getByTestId("add-another-statement").click();
  await page.getByTestId("statement-file").setInputFiles(QUARTZLINE);
  await page.getByTestId("statement-review").waitFor();
  await page.getByTestId("commit-statement").click();
  await page.getByTestId("statement-added").waitFor();
  await page.getByTestId("continue-to-goals").click();
  await page.waitForURL(/\/onboarding\/goals/);
}

/** The ten core answers with their rationales, then one review: behaviour, the concentrated positions and the overall assessment stay open. */
async function coreAnswers(page) {
  await choose(page, "objectives", "Grow wealth");
  await reveal(page, "timeHorizon");
  await page.locator("#dq-timeHorizon-years").fill("15");
  await page.locator("#dq-timeHorizon-years").blur();
  await choose(page, "liquidity", "No planned withdrawals");
  await choose(page, "income", "No income needed");
  await choose(page, "lossWillingness", "Moderate");
  await choose(page, "lossAbility", "Moderate");
  await q(page, "lossWillingness").getByLabel("Rationale (needed before review)").fill("Would accept a fall of 10 to 20% to pursue growth (synthetic).");
  await q(page, "lossAbility").getByLabel("Rationale (needed before review)").fill("15-year horizon, no planned withdrawals (synthetic).");
  await choose(page, "taxSensitivity", "High");
  await choose(page, "securitiesToRetain", "None");
  await choose(page, "restrictedInvestments", "None");
  await choose(page, "otherConstraints", "None");
  await page.getByTestId("record-review").click();
}

const BEHAVIOUR = ["Wait and do nothing", "A balance of steadiness and growth", "10 to 20%", "Held"];
async function answerBehaviour(page) {
  const sec = await reveal(page, "behaviour");
  for (const b of BEHAVIOUR) await sec.getByRole("button", { name: b, exact: true }).first().click();
}
async function answerConcentrations(page, onlyFirst = false) {
  const sec = await reveal(page, "concentrations");
  const rows = sec.getByTestId("concentration-row");
  const n = await rows.count();
  for (let i = 0; i < (onlyFirst ? 1 : n); i++) await rows.nth(i).getByRole("button", { name: "Keep", exact: true }).click();
  return n;
}
async function answerRisk(page) {
  const sec = await reveal(page, "riskAssessment");
  await sec.getByRole("button", { name: "Moderate", exact: true }).first().click();
  await page.locator("#dq-riskAssessment-rationale").fill("Willingness and capacity both moderate; held through past falls; 15-year horizon (synthetic).");
  await page.locator("#dq-riskAssessment-rationale").blur();
}
/** A recommended question, answered and left unreviewed: it must never block. */
async function answerExperience(page) {
  await reveal(page, "experience");
  await page.locator("#dq-experience-years").fill("12");
  await page.locator("#dq-experience-years").blur();
}

/** The saved workspace as the browser holds it, for compare.mts (what a share to Claude is built from). */
async function dump(page) {
  await page.waitForTimeout(800); // let the last save land
  return page.evaluate(() => {
    const out = {};
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      out[k] = window.localStorage.getItem(k);
    }
    return out;
  });
}

module.exports = { O, L, squash, q, reveal, choose, onboard, coreAnswers, answerBehaviour, answerConcentrations, answerRisk, answerExperience, dump };
