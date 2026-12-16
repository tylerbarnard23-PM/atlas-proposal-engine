// Discovery guidance, after: the fictional Okafor household with the same three required questions open as before.cjs.
// Covers the owner's acceptance points 1-8 and writes the brief for point 9 (compared with brief.cjs runs). The
// questionnaire part is recorded as a short video. Fictional household only; no Claude call.
// Usage: node after.cjs <outDir> <desktop|mobile>
const fs = require("fs");
const path = require("path");
const { chromium, devices } = require("playwright");
const K = require("./okafor.cjs");

const [OUT, DEVICE = "desktop"] = process.argv.slice(2);
const P = DEVICE === "mobile" ? "m" : "d";
const { note, check, shot, save } = K.L.recorder(OUT, DEVICE, P);
const { O, squash } = K;
const pause = (page, ms) => page.waitForTimeout(ms);

const outstanding = (page) =>
  page.locator('[data-testid^="outstanding-"][data-kind]').evaluateAll((els) => els.map((e) => e.getAttribute("data-testid").replace("outstanding-", "")));
const count = async (page) => squash(await page.getByTestId("discovery-progress").innerText());
const focusIn = (page) =>
  page.evaluate(() => {
    const a = document.activeElement;
    const sec = a?.closest("section[data-question]");
    const r = sec?.getBoundingClientRect();
    return {
      question: sec?.getAttribute("data-question") ?? null,
      highlighted: sec?.getAttribute("data-highlight") === "true",
      tag: a?.tagName,
      id: a?.id || null,
      onScreen: !!r && r.top < window.innerHeight && r.bottom > 0,
    };
  });

(async () => {
  const browser = await chromium.launch();

  // Setup, unrecorded: onboarding with the core answers reviewed, as in before.cjs.
  const setup = await K.L.newPage(browser, devices, DEVICE, note);
  await K.onboard(setup.page);
  {
    const page = setup.page;
    const status = squash(await page.getByTestId("goals-status").innerText());
    note("onboarding goals status", status);
    check("onboarding: the primary action is Finish required questions", await page.getByTestId("finish-required").first().isVisible(), status);
    const draft = squash(await page.getByTestId("prepare-with-claude").first().innerText());
    check("onboarding: preparing with Claude stays available, labelled as a preliminary draft", /preliminary draft/i.test(draft), draft);
    await shot(page, "onboarding-goals");
  }
  await K.coreAnswers(setup.page);
  await K.L.fillFullName(setup.page);
  const state = await setup.ctx.storageState();
  await setup.ctx.close();

  // The improved questionnaire, recorded.
  const videoDir = path.join(OUT, "video-raw");
  const opts = DEVICE === "mobile" ? { ...devices["iPhone 13"] } : { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 };
  const size = DEVICE === "mobile" ? { width: 390, height: 844 } : { width: 1440, height: 900 };
  const ctx = await browser.newContext({ ...opts, storageState: state, recordVideo: { dir: videoDir, size } });
  const page = await ctx.newPage();
  page.setDefaultTimeout(30_000);
  page.on("dialog", (d) => d.accept());
  page.on("pageerror", (e) => note("PAGEERROR", e.message.slice(0, 300)));

  // 1. Every outstanding required question, at the top, named, with what is missing and a specific action.
  await page.goto(`${O}/engagement/client/goals`, { waitUntil: "networkidle" });
  await page.locator("#discovery-outstanding").waitFor();
  await pause(page, 900);
  const nextLabel = squash(await page.getByTestId("next-label").innerText());
  const nextGo = squash(await page.getByTestId("next-go").innerText());
  note("next step", `${nextLabel} | ${nextGo}`);
  check("1: the next step's button is specific, not Show me", nextGo === "Finish required questions", nextGo);
  const items = await outstanding(page);
  note("outstanding", items.join(" "));
  check("1: the list names exactly the three open required questions", JSON.stringify([...items].sort()) === JSON.stringify(["behaviour", "concentrations", "riskAssessment"]), items);
  for (const id of items) {
    const row = squash(await page.getByTestId(`outstanding-${id}`).innerText());
    note(`row ${id}`, row);
    check(`1: ${id} says what is missing and what to do`, /Not discussed yet|missing|needed|reason/i.test(row) && !/Show me/.test(row), row);
  }
  const first = await count(page);
  note("count", first);
  check("1: one completion count", (await page.getByText(/required questions complete/).count()) === 1, first);
  await shot(page, "goals-top");

  // 2. Every link opens the exact question and focuses its field (released main focused the whole card).
  for (const id of items) {
    await page.getByTestId(`outstanding-go-${id}`).click();
    await pause(page, 700);
    const f = await focusIn(page);
    note(`go ${id}`, f);
    check(`2: ${id}: focus lands in that question, highlighted and on screen`, f.question === id && f.highlighted && f.onScreen, f);
    if (id === items[0]) await shot(page, "go-first-question");
    await page.locator("#discovery-outstanding").scrollIntoViewIfNeeded();
  }

  // 4/5. A changed answer reappears as Review and the count drops; Outstanding only hides the rest.
  await K.choose(page, "taxSensitivity", "Low");
  await pause(page, 500);
  const afterChange = await outstanding(page);
  const changedRow = squash(await page.getByTestId("outstanding-taxSensitivity").innerText().catch(() => ""));
  note("after changing tax sensitivity", { afterChange, changedRow, count: await count(page) });
  check("5: a changed answer returns to the list as Review", afterChange.includes("taxSensitivity") && /Review/.test(changedRow), changedRow);
  check("4: the count drops when a reviewed answer changes", (await count(page)) !== first, await count(page));
  await page.locator("#discovery-outstanding").scrollIntoViewIfNeeded();
  await page.getByTestId("outstanding-only").check();
  await pause(page, 500);
  const visibleSections = await page.locator("section[data-question]").evaluateAll((els) => els.filter((e) => e.offsetParent !== null).map((e) => e.getAttribute("data-question")));
  note("outstanding only shows", visibleSections.join(" "));
  check(
    "4: Outstanding only shows just the outstanding questions",
    visibleSections.length > 0 && visibleSections.every((v) => ["behaviour", "concentrations", "riskAssessment", "taxSensitivity"].includes(v)),
    visibleSections,
  );
  await shot(page, "outstanding-only");
  await page.getByTestId("outstanding-only").uncheck();

  // 3. Guided completion from the next-step bar's button (the one that said "Show me" before), one question at a time.
  await page.getByTestId("next-go").click();
  await page.waitForURL(/discovery=guided/);
  await page.locator("#discovery-guided").waitFor();
  await pause(page, 900);
  let f = await focusIn(page);
  const firstGuided = await page.locator("#discovery-guided").getAttribute("data-question");
  note("guided opens on", { firstGuided, f });
  check("3: guided opens on the first outstanding question, focused", f.question === firstGuided, f);
  const barButtons = await page.getByTestId("next-go").count();
  const primaries = await page.locator("#discovery-guided").getByRole("button", { name: /^Save & (next|finish)/ }).count();
  check("5: one primary action in guided mode (Save & next; the bar keeps its label, drops its button)", barButtons === 0 && primaries === 1, { barButtons, primaries });
  await shot(page, "guided-first");
  const seen = [];
  let reloaded = false;
  for (let step = 0; step < 8; step++) {
    const g = page.locator("#discovery-guided");
    if ((await g.getAttribute("data-done")) === "true") break;
    const id = await g.getAttribute("data-question");
    const pos = squash(await page.getByTestId("guided-position").innerText());
    note(`guided step ${step + 1}`, `${id} · ${pos}`);
    seen.push(id);
    if (id === "behaviour") await K.answerBehaviour(page);
    if (id === "riskAssessment") await K.answerRisk(page);
    if (id === "concentrations") {
      const n = await K.answerConcentrations(page, true);
      await pause(page, 400);
      const partial = squash(await page.getByTestId("guided-missing").innerText());
      note("concentrations after one of", { n, partial });
      check("5: a conditional answer covering one position still names what remains", n < 2 || /position|cover|intent/i.test(partial), partial);
      await K.answerConcentrations(page);
    }
    // taxSensitivity needs only the advisor's review.
    await pause(page, 400);
    const missing = squash(await page.getByTestId("guided-missing").innerText());
    note(`  needs`, missing);
    const mark = page.getByTestId(`mark-reviewed-${id}`);
    check(`3: ${id}: Mark reviewed is the advisor's own click`, await mark.isEnabled(), missing);
    if (id === "riskAssessment") await shot(page, "guided-risk-before-review");
    await mark.click();
    await pause(page, 400);
    check(`3: ${id}: stays on screen after review until Save & next`, (await g.getAttribute("data-question")) === id, await g.getAttribute("data-question"));
    if (!reloaded) {
      // 6. Reload mid-way: the answers and the guided position survive.
      reloaded = true;
      const before = await count(page);
      await page.reload({ waitUntil: "networkidle" });
      await page.locator("#discovery-guided").waitFor();
      await pause(page, 600);
      const after = await count(page);
      note("reload", { before, after, url: page.url() });
      check("6: reload keeps the answers, the review and the guided question", after === before && (await page.locator("#discovery-guided").getAttribute("data-question")) === id, { before, after });
      // Switching views keeps them too.
      await page.getByTestId("mode-full").click();
      await page.locator("#discovery-outstanding").waitFor();
      check("6: the full view shows the same count", (await count(page)) === before, await count(page));
      await page.getByTestId("mode-guided").click();
      await page.locator("#discovery-guided").waitFor();
      await pause(page, 500);
    }
    const c = await count(page);
    note("  count", c);
    await page.getByTestId("guided-save-next").click();
    await pause(page, 700);
  }
  note("guided order", seen.join(" "));
  check("3: guided mode reached every outstanding question without searching", ["behaviour", "concentrations", "riskAssessment", "taxSensitivity"].every((x) => seen.includes(x)), seen);
  const done = (await page.locator("#discovery-guided").getAttribute("data-done")) === "true";
  check("3/4: guided mode ends with required discovery complete", done && /Required discovery complete/.test(await count(page)), await count(page));
  await shot(page, "guided-done");

  // 7. A recommended answer left unreviewed never blocks.
  await page.getByTestId("guided-view-full").click();
  await page.locator("#discovery-outstanding").waitFor();
  await K.answerExperience(page);
  await pause(page, 500);
  const expStatus = await page.locator('section[data-question="experience"]').getAttribute("data-plain-status");
  note("experience", expStatus);
  check("7: an unreviewed recommended answer reads Needs review and does not block", expStatus === "needs_review" && /Required discovery complete/.test(await count(page)), { expStatus, count: await count(page) });
  check("7: the outstanding list stays empty", (await outstanding(page)).length === 0, await outstanding(page));

  // 8. Continue to Proposal is the primary action.
  const status = page.getByTestId("objectives-status");
  await status.scrollIntoViewIfNeeded();
  const st = squash(await status.innerText());
  note("objectives status", st);
  check("8: Continue to Proposal is the primary action once discovery is complete", /Required discovery is complete\./.test(st) && /Continue to Proposal/.test(st) && !(await page.getByTestId("finish-required").count()), st);
  const nextAfter = squash(await page.getByTestId("next-label").innerText());
  note("next step after", nextAfter);
  check("8: the next step no longer asks for discovery", !/discovery/i.test(nextAfter), nextAfter);
  await shot(page, "complete-continue");
  await status.getByTestId("continue-to-ai").click();
  await page.waitForURL(/\/engagement\/proposal/);
  await pause(page, 1200);
  await shot(page, "proposal-stage");
  check("8: Continue to Proposal opens the Proposal stage", /\/engagement\/proposal/.test(page.url()), page.url());

  // 9. The saved workspace, from which compare.mts builds what a share to Claude carries.
  const saved = await K.dump(page);
  fs.writeFileSync(path.join(OUT, `workspace-guided-${P}.json`), JSON.stringify(saved, null, 1));
  note("saved keys", Object.keys(saved).join(" "));

  await ctx.close();
  const vids = fs.existsSync(videoDir) ? fs.readdirSync(videoDir).filter((f) => f.endsWith(".webm")) : [];
  if (vids[0]) fs.renameSync(path.join(videoDir, vids[0]), path.join(OUT, `questionnaire-${DEVICE}.webm`));
  await browser.close();
  process.exit(save() ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(2);
});
