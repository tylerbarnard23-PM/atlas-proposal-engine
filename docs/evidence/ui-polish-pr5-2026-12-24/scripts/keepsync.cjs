// UI polish PR 5 (8o) acceptance: on the fictional Okafor household, Keep under Concentrated positions and
// Securities to retain stay one instruction, whichever place the advisor edits. Isolated *.localhost origin.
const { chromium, devices } = require("playwright");
const path = require("node:path");
const VP = process.argv[2] === "phone" ? "phone" : "desktop";
const PORT = process.argv[3] || "3995";
const ST = process.argv[4];
const SHOTS = process.argv[5] || path.join(__dirname, "shots");
const ORIGIN = `http://pr5-keep-${VP}.localhost:${PORT}`;
const ctxOpts = VP === "phone" ? { ...devices["iPhone 13"] } : { viewport: { width: 1440, height: 900 } };
const log = (...a) => console.log(...a);
(async () => {
  const browser = await chromium.launch();
  const page = await (await browser.newContext(ctxOpts)).newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => d.accept());
  await page.goto(ORIGIN + "/clients", { waitUntil: "networkidle" });
  await page.waitForTimeout(800);
  await page.click("[data-testid=clients-upload]");
  await page.waitForURL(/onboarding/);
  await page.waitForTimeout(800);
  await page.fill("[data-testid=household-name]", "Okafor Household (fictional)");
  await page.fill("[data-testid=client-name]", "Daniel & Priya Okafor (fictional)");
  for (const [i, f] of ["okafor-brokerage.pdf", "okafor-ira.pdf"].entries()) {
    if (i > 0) await page.click("[data-testid=add-another-statement]");
    await page.setInputFiles("[data-testid=statement-file]", path.join(ST, f));
    await page.waitForSelector("[data-testid=commit-statement]", { timeout: 20000 });
    await page.click("[data-testid=confirm-statement-values]");
    await page.click("[data-testid=commit-statement]");
    await page.waitForTimeout(1200);
  }
  await page.click("[data-testid=continue-to-goals]");
  await page.waitForURL(/onboarding\/goals/);
  await page.goto(ORIGIN + "/client-objectives", { waitUntil: "networkidle" });
  await page.waitForTimeout(1200);
  await page.click("[data-testid=mode-full]");
  await page.waitForTimeout(600);
  const toggle = page.locator("[data-testid=section-toggle-D]");
  if ((await toggle.getAttribute("aria-expanded")) !== "true") await toggle.click();
  await page.waitForTimeout(400);
  const conc = page.locator('[data-question="concentrations"]').first();
  const retain = page.locator('[data-question="securitiesToRetain"]').first();
  const rows = conc.locator("[data-testid=concentration-row]");
  const labels = (await rows.allInnerTexts()).map((t) => t.split("\n")[0].replace(/\d+(\.\d+)?% of the portfolio.*$/, "").trim());
  log("concentration rows:", JSON.stringify(labels));
  const msRow = rows.filter({ hasText: /Microsoft/i }).first();
  const msLabel = labels.find((l) => /Microsoft/i.test(l));
  const intentOf = async (row) => (await row.locator('button[aria-pressed="true"]').allInnerTexts()).filter((t) => /Keep|Reduce|Undecided/.test(t));
  const retainInput = retain.locator('input[id$="-securitiesToRetain-list"]');
  const state = async (step) => {
    await page.waitForTimeout(500);
    const r = { step, microsoftIntent: await intentOf(msRow), retain: await retainInput.inputValue() };
    log(JSON.stringify(r));
    return r;
  };
  // 1. As on 23 Dec: Microsoft recorded as Reduce gradually first.
  await msRow.getByRole("button", { name: "Reduce gradually", exact: true }).click();
  const s1 = await state("1 Concentrated positions: Microsoft = Reduce gradually");
  // 2. The advisor adds Microsoft to Securities to retain.
  await retainInput.fill(msLabel);
  await retainInput.press("Enter");
  await retainInput.blur();
  const s2 = await state("2 Securities to retain: add Microsoft");
  await retain.screenshot({ path: path.join(SHOTS, `keep-${VP}-2-retain.png`) }).catch(() => {});
  await msRow.screenshot({ path: path.join(SHOTS, `keep-${VP}-2-concentration.png`) }).catch(() => {});
  // 3. The other way round: Microsoft back to Reduce gradually leaves the list.
  await msRow.getByRole("button", { name: "Reduce gradually", exact: true }).click();
  const s3 = await state("3 Concentrated positions: Microsoft = Reduce gradually again");
  // 4. Keep in Concentrated positions puts it back on the list.
  await msRow.getByRole("button", { name: "Keep", exact: true }).click();
  const s4 = await state("4 Concentrated positions: Microsoft = Keep");
  await conc.screenshot({ path: path.join(SHOTS, `keep-${VP}-4-concentrations.png`) }).catch(() => {});
  // 5. Removing it from the list makes it Undecided.
  await retainInput.fill("");
  await retainInput.press("Enter");
  await retainInput.blur();
  const s5 = await state("5 Securities to retain: remove Microsoft");
  const ok =
    s1.microsoftIntent.join() === "Reduce gradually" &&
    s2.microsoftIntent.join() === "Keep" && s2.retain.includes("Microsoft") &&
    s3.microsoftIntent.join() === "Reduce gradually" && !/Microsoft|MSFT/.test(s3.retain) &&
    s4.microsoftIntent.join() === "Keep" && /Microsoft|MSFT/.test(s4.retain) &&
    s5.microsoftIntent.join() === "Undecided" && !/Microsoft|MSFT/.test(s5.retain);
  log("RESULT", ok ? "PASS" : "FAIL", "errors", JSON.stringify(errors));
  await browser.close();
  process.exit(ok ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
