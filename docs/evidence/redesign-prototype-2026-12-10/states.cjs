// Failure, recovery and returning-advisor states in the prototype, driven through its controls panel.
const { chromium, devices } = require("playwright");
const fs = require("fs");
const BASE = process.env.BASE || "http://proto.localhost:3977";
const OUT = process.argv[2] || "states";
fs.mkdirSync(OUT, { recursive: true });
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
  const p = await ctx.newPage();
  const errors = [];
  p.on("pageerror", (e) => errors.push(String(e)));
  const shot = async (name) => { await p.waitForTimeout(400); await p.screenshot({ path: `${OUT}/${name}.png` }); };
  const jump = async (n) => {
    await p.click('[data-testid="controls-open"]');
    await p.selectOption("#jump", String(n));
    await p.click('[data-testid="controls-jump"]');
    await p.waitForTimeout(1500);
  };
  const sim = async (key, on = true) => {
    await p.click('[data-testid="controls-open"]');
    const c = p.locator(`[data-testid="sim-${key}"]`);
    if ((await c.isChecked()) !== on) await c.click();
    await p.click('[aria-label="Close controls"]');
  };
  const results = [];
  const ok = (name, cond) => results.push(`${cond ? "PASS" : "FAIL"} ${name}`);
  await p.goto(`${BASE}/prototype`);
  await p.waitForSelector('[data-testid="controls-open"]');
  await shot("00-controls-closed");
  await p.click('[data-testid="controls-open"]');
  await shot("01-controls-open");
  await p.click('[aria-label="Close controls"]');

  // Extraction failure and retry
  await jump(2);
  await sim("failNextExtraction");
  await p.click('[data-testid="upload-statements"]');
  await p.waitForSelector("text=couldn't be read", { timeout: 10000 });
  await shot("02-extraction-failed");
  ok("extraction failure shown", await p.isVisible("text=Nothing was saved"));
  await p.click('[data-testid="upload-statements"]');
  await p.waitForSelector('[data-testid="household-total"]', { timeout: 15000 });
  ok("extraction retry succeeds", true);

  // Share failure, answers kept, retry
  await jump(9);
  await sim("failNextShare");
  await p.locator('[data-testid="consent"]').check();
  await p.click('[data-testid="share-send"]');
  await p.waitForSelector('[data-testid="share-failed"]', { timeout: 10000 });
  await p.locator('[data-testid="share-failed"]').scrollIntoViewIfNeeded();
  await shot("03-share-failed");
  await p.click('[data-testid="share-send"]');
  await p.waitForSelector('[data-testid="ask-claude"]', { timeout: 10000 });
  await shot("04-share-retried");
  ok("share retry saves update 1", await p.isVisible("text=Update 1 is saved"));

  // Connection expires before Claude reads
  await sim("expireConnection");
  await p.click('[data-testid="ask-claude"]');
  await p.waitForSelector("text=sign in again", { timeout: 10000 });
  await p.evaluate(() => window.scrollTo(0, 0));
  await shot("05-connection-expired");
  ok("expired state in rail", await p.isVisible("text=Claude connection expired"));
  await p.click('[data-testid="connect-claude"]');
  await p.click('[data-testid="simulate-signin"]');
  await p.waitForSelector('text=Claude connected since', { timeout: 15000 });
  await p.click('[data-testid="ask-claude"]');
  await p.waitForSelector('[data-testid="answer-share"]', { timeout: 10000 });
  ok("after reconnect Claude asks its question", true);

  // Returning advisor while a question waits
  await p.click('[data-testid="controls-open"]');
  await p.click("text=Return after 2 days");
  await p.waitForSelector('[data-testid="resume"]');
  await shot("06-returning-advisor");
  ok("resume names the question", await p.isVisible("text=Claude asked a question"));
  await p.click('[data-testid="resume-go"]');
  await p.waitForSelector('[data-testid="answer-share"]');
  ok("resume returns to the question", true);

  // Today's limit: refused, trimmed, labelled
  await p.click('[data-testid="controls-open"]');
  await p.click('button:text-is("Today: 4 trades")');
  await p.click('[aria-label="Close controls"]');
  await jump(13);
  await p.click('[data-testid="ask-claude"]');
  await p.waitForSelector('[data-testid="approve"]', { timeout: 15000 });
  await p.locator("text=Plan cut to fit").scrollIntoViewIfNeeded();
  await shot("07-today-limit");
  ok("limit refusal labelled", await p.isVisible("text=Plan cut to fit"));
  await p.click('[data-testid="controls-open"]');
  await p.click('button:text-is("Proposed: 8 groups")');
  await p.click('[aria-label="Close controls"]');

  // Unfunded edit blocks approval
  await jump(14);
  const agg = p.locator('input[aria-label^="Amount to buy for iShares"]');
  await agg.scrollIntoViewIfNeeded();
  await agg.fill("900,000"); await agg.press("Enter");
  await p.waitForSelector('[data-testid="group-problem"]');
  await p.locator('[data-testid="group-problem"]').scrollIntoViewIfNeeded();
  await shot("08-unfunded-edit");
  ok("approve disabled when unfunded", await p.isDisabled('[data-testid="approve"]'));

  // Generation failure and retry
  await jump(17);
  await sim("failNextGeneration");
  await p.click('[data-testid="generate"]');
  await p.waitForSelector('[data-testid="generate-failed"]', { timeout: 15000 });
  await shot("09-generation-failed");
  await p.click('[data-testid="generate"]');
  await p.waitForSelector('[data-testid="doc-client"]', { timeout: 15000 });
  await p.click('[data-testid="doc-client"]');
  await shot("10-client-proposal-preview");
  ok("documents after retry", true);
  await p.keyboard.press("Escape");

  // Walkthrough mode hides the controls
  await p.goto(`${BASE}/prototype/okafor/deliver?walkthrough=1`);
  await p.waitForTimeout(800);
  ok("walkthrough hides controls", !(await p.isVisible('[data-testid="controls-open"]')));
  await p.keyboard.press("Shift+P");
  await p.waitForTimeout(300);
  ok("Shift+P shows controls", await p.isVisible('[data-testid="controls-open"]'));

  // Isolation: nothing under the workspace keys
  const keys = await p.evaluate(() => Object.keys(localStorage));
  ok(`only prototype keys in storage (${keys.join(", ")})`, keys.every((k) => k.startsWith("stratovell-prototype")));

  // Phone
  const phone = await b.newContext({ ...devices["iPhone 13"] });
  const m = await phone.newPage();
  await m.goto(`${BASE}/prototype`);
  await m.waitForSelector('[data-testid="controls-open"]');
  await m.click('[data-testid="controls-open"]');
  await m.selectOption("#jump", "14");
  await m.click('[data-testid="controls-jump"]');
  await m.waitForSelector('[data-testid="approve"]', { timeout: 15000 });
  await m.waitForTimeout(500);
  await m.screenshot({ path: `${OUT}/11-phone-proposal.png` });
  await m.evaluate(() => window.scrollTo(0, 900));
  await m.waitForTimeout(300);
  await m.screenshot({ path: `${OUT}/12-phone-groups.png` });
  const overflow = await m.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  ok("no horizontal page scroll on phone", !overflow);

  console.log([...results, `page errors: ${errors.length}`, ...errors.slice(0, 5)].join("\n"));
  fs.writeFileSync(`${OUT}/results.txt`, [...results, `page errors: ${errors.length}`, ...errors].join("\n"));
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
