// Discovery guidance, before (released main d979b4c): the fictional Okafor household with three required discovery
// questions left open, as the owner met it. The next step says "Complete 3 required discovery questions" and its
// generic button highlights the whole questionnaire card. Fictional household only; no Claude call.
// Usage: node before.cjs <outDir> <desktop|mobile>
const path = require("path");
const { chromium, devices } = require("playwright");
const L = require("../proposal-stage-2026-12-13/lib.cjs");

const [OUT, DEVICE = "desktop"] = process.argv.slice(2);
const P = DEVICE === "mobile" ? "m" : "d";
const { note, check, shot, save } = L.recorder(OUT, DEVICE, P);
const O = L.O;
const STATEMENTS = path.join(__dirname, "..", "statement-first-onboarding-2026-12-08", "statements");
const QUARTZLINE = path.join(__dirname, "..", "okafor-acceptance-2026-12-15", "statements", "okafor-individual-quartzline-2026-11-30.pdf");
const squash = (t) => String(t ?? "").replace(/\s+/g, " ").trim();

(async () => {
  const browser = await chromium.launch();
  const { page } = await L.newPage(browser, devices, DEVICE, note);
  const q = (id) => page.locator(`section[data-question="${id}"]`);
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
  // The ten core answers, recorded and reviewed; behaviour, the concentrated positions and the overall assessment stay open.
  const choose = (id, name) => q(id).getByRole("button", { name, exact: true }).first().click();
  await choose("objectives", "Grow wealth");
  await page.locator("#dq-timeHorizon-years").fill("15");
  await page.locator("#dq-timeHorizon-years").blur();
  await choose("liquidity", "No planned withdrawals");
  await choose("income", "No income needed");
  await choose("lossWillingness", "Moderate");
  await choose("lossAbility", "Moderate");
  await q("lossWillingness").getByLabel("Rationale (needed before review)").fill("Would accept a fall of 10 to 20% to pursue growth (synthetic).");
  await q("lossAbility").getByLabel("Rationale (needed before review)").fill("15-year horizon, no planned withdrawals (synthetic).");
  await choose("taxSensitivity", "High");
  await choose("securitiesToRetain", "None");
  await choose("restrictedInvestments", "None");
  await choose("otherConstraints", "None");
  await page.getByTestId("record-review").click();
  await L.fillFullName(page);
  await page.goto(`${O}/engagement/client/goals`, { waitUntil: "networkidle" });
  await page.locator("#client-discovery").waitFor();
  await page.waitForTimeout(600);
  const label = squash(await page.getByTestId("next-label").innerText());
  const button = squash(await page.getByTestId("next-go").innerText());
  note("next step", `${label} | ${button}`);
  check("before: the next step counts open required questions without naming them", /Complete \d+ required discovery question/.test(label), label);
  await shot(page, "goals-top");
  await page.getByTestId("next-go").click();
  await page.waitForTimeout(700);
  const focused = await page.evaluate(() => ({ id: document.activeElement?.id, tag: document.activeElement?.tagName, ring: document.getElementById("client-discovery")?.className.includes("ring-gold-400") }));
  note("after the next-step button", focused);
  check("before: the button focuses the whole questionnaire card, not a question", focused.id === "client-discovery", focused);
  await shot(page, "show-me-highlight");
  await shot(page, "show-me-full", { fullPage: true });
  const open = await page.locator('section[data-question][data-requirement="required"]').evaluateAll((els) => els.map((e) => `${e.getAttribute("data-question")}:${e.getAttribute("data-status")}`));
  note("required questions", open.join(" "));
  await browser.close();
  process.exit(save() ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(2);
});
