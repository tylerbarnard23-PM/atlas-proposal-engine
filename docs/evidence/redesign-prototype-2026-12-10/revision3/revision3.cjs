// Revision 3 checks for the independent review of PR #142 at 21a2787, driven through the prototype UI on desktop or
// phone (argv[3] = "phone"). Run against 21a2787 first (the defects show as FAIL), then against the fix.
// Fictional data, simulated Claude; the browser origin is an isolated *.localhost.
const { chromium, devices } = require("playwright");
const fs = require("fs");
const BASE = process.env.BASE || "http://proto.localhost:3977";
const OUT = process.argv[2] || "revision3";
const PHONE = process.argv[3] === "phone";
fs.mkdirSync(OUT, { recursive: true });

(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext(PHONE ? { ...devices["iPhone 13"] } : { viewport: { width: 1440, height: 900 } });
  const p = await ctx.newPage();
  const errors = [];
  p.on("pageerror", (e) => errors.push(String(e)));
  const results = [];
  let n = 0;
  const ok = (name, cond, extra = "") => results.push(`${cond ? "PASS" : "FAIL"} ${name}${extra ? ` (${extra})` : ""}`);
  const overflow = [];
  const shot = async (name, full = false) => {
    await p.waitForTimeout(450);
    const wide = await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    if (wide > 1) overflow.push(`${name} +${wide}px`);
    await p.screenshot({ path: `${OUT}/${String(++n).padStart(2, "0")}-${name}.png`, fullPage: full });
  };
  const seen = async (sel, timeout = 8000) => p.waitForSelector(sel, { timeout }).then(() => true, () => false);
  const text = async (sel) => (await p.locator(sel).first().innerText().catch(() => "")).replace(/\s+/g, " ").trim();
  const next = async () => text(PHONE ? '[data-testid="mobile-next-label"]' : '[data-testid="next-label"]');
  const controls = async () =>
    p.evaluate(() => window.scrollTo(0, window.scrollY)).then(() => p.click('[data-testid="controls-open"]', { timeout: 8000 }).catch(async (e) => {
      await p.screenshot({ path: `${OUT}/controls-blocked.png` });
      console.error("BLOCKED at", results.length, "checks;", p.url());
      throw e;
    }));
  const closeControls = async () => p.click('[aria-label="Close controls"]').catch(() => {});
  const jump = async (step, path) => {
    await controls();
    await p.selectOption("#jump", String(step));
    await p.click('[data-testid="controls-jump"]');
    await p.waitForURL(`**${path}`, { timeout: 30000 });
    await p.waitForTimeout(900);
  };
  const runCase = async (id) => {
    await controls();
    const has = await p.locator(`[data-testid="case-${id}"]`).count();
    if (!has) {
      await closeControls();
      return false;
    }
    await p.click(`[data-testid="case-${id}"]`);
    await p.waitForTimeout(3500);
    return true;
  };
  const sim = async (key, on = true) => {
    await controls();
    const c = p.locator(`[data-testid="sim-${key}"]`);
    if ((await c.isChecked()) !== on) await c.click();
    await closeControls();
  };
  const scrollTo = async (sel) => {
    await p.locator(sel).first().scrollIntoViewIfNeeded().catch(() => {});
    await p.waitForTimeout(250);
  };
  const continueButtons = async () => p.locator('[data-testid="ask-claude"]:visible').count();

  await p.goto(`${BASE}/prototype`);
  await p.waitForSelector('[data-testid="controls-open"]');

  // 1. Share "None", then pick Apple, NVIDIA and Microsoft while the update is sending (slow network).
  await jump(11, "/prototype/okafor/proposal");
  await sim("slow");
  await p.click('[data-testid="question-open"] [data-testid="retain-none"]');
  await p.click('[data-testid="answer-share"]');
  await p.waitForTimeout(400);
  for (const name of ["Apple Inc.", "NVIDIA Corporation", "Microsoft Corporation"]) await p.click(`[data-testid="question-open"] button:has-text("${name}")`, { timeout: 2000 }).catch(() => {});
  await p.waitForTimeout(3600);
  await sim("slow", false);
  await scrollTo("#question");
  const card1 = await text("#question");
  ok("1 never labelled Answer shared with the unshared picks", !(card1.includes("Answer shared") && card1.includes("Apple")), card1.slice(0, 160));
  ok("1 Claude received None", (await text('[data-testid="answer-received"]')).includes("None"));
  ok("1 the picks shown as changed, not shared", (await text('[data-testid="answer-unshared"]')).includes("Apple"));
  ok("1 conflict explained with its choices", await seen('#question [data-testid="retain-conflict"]', 2000));
  ok("1 no share or continue action while it conflicts", (await p.locator('[data-testid="answer-change-share"]').count()) === 0 && (await continueButtons()) === 0);
  ok("1 next action resolves the conflict", /^Resolve 1 item/.test(await next()), await next());
  await shot("r1-edit-while-sending");

  // 2. Claude asks for the withdrawal currency with USD 15,000 recorded; confirming it advances.
  await runCase("currency-question");
  await seen('[data-testid="question-open"]');
  await scrollTo('[data-testid="question-open"]');
  ok("2 USD 15,000 already recorded", (await p.locator('[data-testid="question-open"] [data-testid="withdrawal-currency"]').inputValue().catch(() => "")) === "USD");
  await shot("r2-confirm-open");
  await p.click('[data-testid="answer-share"]');
  ok("2 confirming advances to Answer shared", await seen('[data-testid="question-answered"]', 8000));
  ok("2 next is Continue in Claude", (await next()) === "Continue in Claude", await next());
  await scrollTo("#question");
  await shot("r2-confirmed");
  if (await seen('[data-testid="ask-claude"]', 1000)) {
    await p.click('[data-testid="ask-claude"]');
    ok("2 Claude continues to a proposal", await seen('[data-testid="approve"]', 15000));
  } else ok("2 Claude continues to a proposal", false, "no Continue in Claude");

  // 3. EUR shared, then changed to USD without sharing.
  await runCase("currency-question");
  await seen('[data-testid="question-open"]');
  await p.selectOption('[data-testid="question-open"] [data-testid="withdrawal-currency"]', "EUR");
  await p.click('[data-testid="answer-share"]');
  await seen('[data-testid="question-answered"]');
  await p.goto(`${BASE}/prototype/okafor/client`);
  await p.waitForSelector('[data-testid="withdrawal-currency"]');
  await p.selectOption('[data-testid="withdrawal-currency"]', "USD");
  await p.goto(`${BASE}/prototype/okafor/proposal`);
  await p.waitForSelector("#question");
  await scrollTo("#question");
  const card3 = await text("#question");
  ok("3 not labelled Answer shared", !card3.includes("Answer shared"), card3.slice(0, 160));
  ok("3 Claude received EUR", (await text('[data-testid="answer-received"]')).includes("EUR"));
  ok("3 the USD change shown as not shared", (await text('[data-testid="answer-unshared"]')).includes("USD"));
  ok("3 exactly one share action", (await p.locator('[data-testid="answer-change-share"]:visible').count()) === 1 && (await p.locator('[data-testid="share-send"]:visible').count()) === 0 && (await continueButtons()) === 0);
  ok("3 next is Share the change with Claude", (await next()) === "Share the change with Claude", await next());
  await shot("r3-eur-shared-usd-unshared");
  if ((await p.locator('[data-testid="answer-change-share"]').count()) > 0) {
    await p.click('[data-testid="answer-change-share"]');
    ok("3 shared change shows USD as shared", (await seen('[data-testid="question-answered"]', 8000)) && (await text('[data-testid="answer-received"]')).includes("USD"));
  } else ok("3 shared change shows USD as shared", false, "no share action");

  // 4. Version 1, withdrawal to 150,000, change shared: one Continue in Claude.
  await jump(18, "/prototype/okafor/deliver");
  await sim("askCurrency", false); // sections 2-3 left Claude asking; section 6 covers a question about the change
  await p.goto(`${BASE}/prototype/okafor/client`);
  await p.waitForSelector('[data-testid="withdrawal-amount"]');
  await p.fill('[data-testid="withdrawal-amount"]', "150000");
  await p.locator('[data-testid="withdrawal-amount"]').blur();
  await p.waitForTimeout(400);
  await p.goto(`${BASE}/prototype/okafor/proposal#changed`);
  await p.waitForSelector('[data-testid="share-change"]');
  await p.click('[data-testid="share-change"]');
  await seen('[data-testid="ask-claude"]', 10000);
  await p.waitForTimeout(500);
  ok("4 one Continue in Claude after sharing the change", (await continueButtons()) === 1, `${await continueButtons()} shown`);
  await scrollTo('[data-testid="changed"]');
  await shot("r4-change-shared", true);
  // ...and the same change with no currency: what's missing, with its field.
  if (await runCase("incomplete-change-after-v1")) {
    await seen('[data-testid="changed"]');
    await scrollTo('[data-testid="changed"]');
    ok("4 incomplete change explained with its field", await seen('[data-testid="changed"] [data-testid="fix-w_ccy"] select', 3000));
    ok("4 no share button while incomplete", (await p.locator('[data-testid="share-change"]').count()) === 0);
    ok("4 next names the missing item", (await next()) === "Resolve 1 item before sharing the change", await next());
    await shot("r4-incomplete-change");
    await p.selectOption('[data-testid="fix-w_ccy"] select', "USD");
    ok("4 share offered once complete", await seen('[data-testid="share-change"]', 3000));
  } else ok("4 incomplete change explained with its field", false, "no review case for it");

  // 5. Delivery preview: each document opens directly; version 1's record keeps its own history.
  await jump(18, "/prototype/okafor/deliver");
  await p.click('[data-testid="doc-record"]');
  await p.waitForSelector('[role="dialog"]');
  ok("5 Advisor record opens the advisor record", (await text('[role="dialog"]')).includes("Advisor record: Okafor Household"));
  const v1record = await text('[role="dialog"]');
  ok("5 version 1 record: 2 updates shared", v1record.includes("Claude: 2 updates shared"));
  await shot("r5-advisor-record");
  await p.keyboard.press("Escape");
  await p.click('[data-testid="doc-client"]');
  await p.waitForSelector('[role="dialog"]');
  ok("5 Client proposal opens the client proposal", (await text('[role="dialog"]')).includes("Investment proposal for the Okafor Household"));
  await p.keyboard.press("Escape");
  // Version 2 after a change; version 1's record must not change.
  try {
  await p.goto(`${BASE}/prototype/okafor/client`);
  await p.waitForSelector('[data-testid="withdrawal-amount"]');
  await p.fill('[data-testid="withdrawal-amount"]', "150000");
  await p.locator('[data-testid="withdrawal-amount"]').blur();
  await p.waitForTimeout(400);
  await p.goto(`${BASE}/prototype/okafor/proposal#changed`);
  await p.click('[data-testid="share-change"]');
  await p.waitForSelector('[data-testid="ask-claude"]', { timeout: 10000 });
  await p.locator('[data-testid="ask-claude"]:visible').first().click();
  await p.waitForSelector('[data-testid="approve"]', { timeout: 15000 });
  await p.click('[data-testid="approve"]');
  await p.click('[data-testid="to-deliver"]');
  await p.waitForSelector('[data-testid="approve-version"]:not([disabled])', { timeout: 10000 });
  await p.click('[data-testid="approve-version"]');
  await p.click('[data-testid="generate"]');
  await p.waitForSelector("text=Documents for version 2", { timeout: 15000 });
  await p.click('[data-testid="reprint-1"]');
  await p.waitForSelector('[role="dialog"]');
  await p.click('[role="dialog"] button:has-text("Advisor record")');
  await p.waitForTimeout(300);
  const reprinted = await text('[role="dialog"]');
  ok("5 version 1 reprint keeps its own sharing history", reprinted.includes("Claude: 2 updates shared"), (reprinted.match(/Claude: \d+ updates shared[^.]*/) ?? [""])[0]);
  await shot("r5-v1-record-after-v2");
  await p.keyboard.press("Escape");
  } catch (e) {
    await shot("r5-path-failed", true);
    ok("5 version 1 reprint keeps its own sharing history", false, `couldn't reach version 2: ${e.message.split("\n")[0]}`);
  }

  // 6. After version 1, Claude asks a question about the shared change: it is shown and answered on the proposal
  // stage, then Claude revises the proposal. (On 21a2787 this left "Review what changed" and a button that did nothing.)
  try {
    await jump(18, "/prototype/okafor/deliver");
    await sim("askCurrency", true);
    await p.goto(`${BASE}/prototype/okafor/client`);
    await p.waitForSelector('[data-testid="withdrawal-amount"]');
    await p.fill('[data-testid="withdrawal-amount"]', "150000");
    await p.locator('[data-testid="withdrawal-amount"]').blur();
    await p.waitForTimeout(400);
    await p.goto(`${BASE}/prototype/okafor/proposal#changed`);
    await p.click('[data-testid="share-change"]');
    await p.waitForSelector('[data-testid="ask-claude"]:visible', { timeout: 10000 });
    await p.locator('[data-testid="ask-claude"]:visible').first().click();
    ok("6 Claude's question shown on the proposal stage", await seen('[data-testid="question-open"]', 10000));
    ok("6 next is Answer Claude's question", (await next()) === "Answer Claude's question", await next());
    ok("6 the change card waits for the answer", (await p.locator('[data-testid="share-change"]').count()) === 0);
    await scrollTo('[data-testid="question-open"]');
    await shot("r6-question-about-change");
    await p.click('[data-testid="answer-share"]');
    ok("6 answer shared", await seen('[data-testid="question-answered"]', 8000));
    ok("6 one Continue in Claude", (await continueButtons()) === 1, `${await continueButtons()} shown`);
    await p.locator('[data-testid="ask-claude"]:visible').first().click();
    ok("6 Claude revises the proposal", await seen('[data-testid="approve"]', 15000));
    ok("6 the change is no longer waiting", (await next()) !== "Review what changed", await next());
    await shot("r6-revised", true);
  } catch (e) {
    await shot("r6-path-failed", true);
    ok("6 question about the change answered on the proposal stage", false, e.message.split("\n")[0]);
  }
  await sim("askCurrency", false).catch(() => {});

  ok("no sideways page scroll at any screenshot", overflow.length === 0, overflow.join(", "));
  ok("no page errors", errors.length === 0, errors.join(" | "));
  fs.writeFileSync(`${OUT}/results.txt`, results.join("\n") + "\n");
  console.log(results.join("\n"));
  await b.close();
})().catch(async (e) => {
  console.error("SCRIPT ERROR", e.message);
  process.exit(1);
});
