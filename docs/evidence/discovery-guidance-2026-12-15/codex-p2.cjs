// Discovery guidance, Codex review of a2b2028 (two P2 findings), reproduced in a real browser with the fictional Okafor
// household. Each check names the exact control that must hold focus, not just the question it sits in.
//   1. An answered but incomplete question must never send the advisor to its reset control ("Not discussed yet"):
//      Enter on that control clears the answer already recorded.
//   2. An unassessed overall risk assessment must send the advisor to a level first, and a rationale must never be
//      typed where it cannot be saved (Save & next, navigation, mode changes and reloads keep it).
// Usage: node codex-p2.cjs <outDir> <desktop|mobile>
const { chromium, devices } = require("playwright");
const K = require("./okafor.cjs");

const [OUT, DEVICE = "desktop"] = process.argv.slice(2);
const P = DEVICE === "mobile" ? "m" : "d";
const { note, check, shot, save } = K.L.recorder(OUT, DEVICE, `${P}-p2`);
const { O, squash } = K;
const pause = (page, ms) => page.waitForTimeout(ms);
const RATIONALE = "Willingness and capacity both moderate; held through past falls; 15-year horizon (synthetic).";

/** The focused control, exactly: its text or id, its question, whether it is pressed, and which row it is in. */
const focused = (page) =>
  page.evaluate(() => {
    const a = document.activeElement;
    const sec = a?.closest("section[data-question]");
    const row = a?.closest('[data-testid="concentration-row"]');
    const rows = row ? [...row.parentElement.querySelectorAll('[data-testid="concentration-row"]')] : [];
    return {
      question: sec?.getAttribute("data-question") ?? null,
      tag: a?.tagName ?? null,
      id: a?.id || null,
      text: (a?.textContent ?? "").replace(/\s+/g, " ").trim(),
      pressed: a?.getAttribute("aria-pressed") ?? null,
      row: row ? rows.indexOf(row) : null,
    };
  });
const pressed = (sec) => sec.locator('button[aria-pressed="true"]').evaluateAll((bs) => bs.map((b) => b.textContent.replace(/\s+/g, " ").trim()));

(async () => {
  const browser = await chromium.launch();
  const { ctx, page } = await K.L.newPage(browser, devices, DEVICE, note);
  page.on("dialog", (d) => d.accept());
  page.on("pageerror", (e) => note("PAGEERROR", e.message.slice(0, 300)));
  await K.onboard(page);
  await K.coreAnswers(page);
  await K.L.fillFullName(page);

  await page.goto(`${O}/engagement/client/goals`, { waitUntil: "networkidle" });
  await page.locator("#discovery-outstanding").waitFor();

  // Finding 1a: behaviour answered in part. The action must land on the first missing answer, never on "Not discussed yet".
  const beh = await K.reveal(page, "behaviour");
  await beh.getByRole("button", { name: "Wait and do nothing", exact: true }).first().click();
  await pause(page, 400);
  await page.locator("#discovery-outstanding").scrollIntoViewIfNeeded();
  await page.getByTestId("outstanding-go-behaviour").click();
  await pause(page, 700);
  let f = await focused(page);
  note("behaviour (partly answered): focused", f);
  check("P2-1: behaviour: the action focuses the first missing answer, not the reset control", f.question === "behaviour" && f.text === "Keeping the value steady matters most" && f.pressed === "false", f);
  await page.keyboard.press("Enter");
  await pause(page, 400);
  let kept = await pressed(K.q(page, "behaviour"));
  note("behaviour after Enter on the focused control", kept);
  check("P2-1: behaviour: Enter on the focused control keeps the recorded answer", kept.includes("Wait and do nothing") && kept.includes("Keeping the value steady matters most"), kept);

  // Finding 1b: concentrations with an intent for the first position only: the next position's intent.
  await K.answerConcentrations(page, true);
  await pause(page, 400);
  await page.locator("#discovery-outstanding").scrollIntoViewIfNeeded();
  await page.getByTestId("outstanding-go-concentrations").click();
  await pause(page, 700);
  f = await focused(page);
  note("concentrations (one intent of three): focused", f);
  check("P2-1: concentrations: the action focuses the second position's intent, not the reset control", f.question === "concentrations" && f.row === 1 && f.text === "Keep" && f.pressed === "false", f);
  await page.keyboard.press("Enter");
  await pause(page, 400);
  const rows = K.q(page, "concentrations").getByTestId("concentration-row");
  const intents = [];
  for (let i = 0; i < (await rows.count()); i++) intents.push(await pressed(rows.nth(i)));
  note("concentration intents after Enter", intents);
  check("P2-1: concentrations: Enter on the focused control keeps the first intent and records the second", intents[0]?.includes("Keep") && intents[1]?.includes("Keep"), intents);
  await shot(page, "concentrations-focus");

  // Finding 2: overall risk assessment not discussed. The action must land on a level, and the rationale waits for it.
  await page.locator("#discovery-outstanding").scrollIntoViewIfNeeded();
  await page.getByTestId("outstanding-go-riskAssessment").click();
  await pause(page, 700);
  f = await focused(page);
  note("riskAssessment (not assessed): focused", f);
  check("P2-2: risk: the action focuses the first level choice (Low), not the rationale or Not assessed yet", f.question === "riskAssessment" && f.text === "Low" && f.pressed === "false", f);
  const lockedFull = await page.locator("#dq-riskAssessment-rationale").isDisabled();
  check("P2-2: risk: the rationale cannot be typed before a level is chosen (full view)", lockedFull, { disabled: lockedFull });
  await shot(page, "risk-level-first");

  // The same two in guided mode.
  await page.goto(`${O}/engagement/client/goals?discovery=guided&q=behaviour#discovery-guided`, { waitUntil: "networkidle" });
  await page.locator("#discovery-guided").waitFor();
  await pause(page, 900);
  f = await focused(page);
  note("guided behaviour: focused", f);
  check("P2-1: guided behaviour: focus lands on the next missing answer, not the reset control", f.question === "behaviour" && f.text === "Under 5%" && f.pressed === "false", f);
  await page.goto(`${O}/engagement/client/goals?discovery=guided&q=riskAssessment#discovery-guided`, { waitUntil: "networkidle" });
  await page.locator("#discovery-guided").waitFor();
  await pause(page, 900);
  f = await focused(page);
  note("guided riskAssessment: focused", f);
  check("P2-2: guided risk: focus lands on Low", f.question === "riskAssessment" && f.text === "Low" && f.pressed === "false", f);
  const g = page.locator("#discovery-guided");
  const rationale = g.locator("textarea").first();
  const lockedGuided = await rationale.isDisabled();
  check("P2-2: guided risk: the rationale cannot be typed before a level is chosen", lockedGuided, { disabled: lockedGuided });
  const hint = squash(await g.innerText());
  check("P2-2: guided risk: the advisor is told to choose the level first", /Choose a level first/i.test(hint), hint.slice(0, 400));
  await shot(page, "guided-risk-level-first");

  // The path Codex found: a rationale typed before any level, then Save & next. It must be impossible or kept.
  let early = null;
  if (!lockedGuided) {
    await rationale.fill(RATIONALE);
    await g.getByRole("button", { name: /^Save & (next|finish)/ }).click();
    await pause(page, 700);
    await page.reload({ waitUntil: "networkidle" });
    await page.goto(`${O}/engagement/client/goals?discovery=guided&q=riskAssessment#discovery-guided`, { waitUntil: "networkidle" });
    await page.locator("#discovery-guided").waitFor();
    await pause(page, 600);
    early = await page.locator("#discovery-guided textarea").first().inputValue();
  }
  check("P2-2: a rationale typed before the level is never silently lost (it cannot be typed, or it is kept)", lockedGuided || early === RATIONALE, { lockedGuided, early });

  // Rationale survives Save & next, a reload, a mode switch and leaving the page.
  await g.getByRole("button", { name: "Moderate", exact: true }).first().click();
  await rationale.fill(RATIONALE);
  await g.getByRole("button", { name: /^Save & (next|finish)/ }).click();
  await pause(page, 700);
  await page.reload({ waitUntil: "networkidle" });
  await page.goto(`${O}/engagement/client/goals`, { waitUntil: "networkidle" });
  await K.reveal(page, "riskAssessment");
  const afterReload = await page.locator("#dq-riskAssessment-rationale").inputValue();
  check("P2-2: the rationale survives Save & next and a reload", afterReload === RATIONALE, afterReload);
  await page.goto(`${O}/engagement/portfolio/accounts`, { waitUntil: "networkidle" });
  await page.goto(`${O}/engagement/client/goals?discovery=guided&q=riskAssessment#discovery-guided`, { waitUntil: "networkidle" });
  await page.locator("#discovery-guided").waitFor();
  const inGuided = await page.locator("#discovery-guided textarea").first().inputValue();
  check("P2-2: the rationale survives leaving the page and switching to guided mode", inGuided === RATIONALE, inGuided);

  save();
  await ctx.close();
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
