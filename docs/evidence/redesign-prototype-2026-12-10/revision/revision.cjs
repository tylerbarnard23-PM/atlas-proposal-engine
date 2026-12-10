// Revision checks for the independent review of PR #142 at a5b4615: each finding's case driven through the prototype UI,
// on desktop or phone (argv[3] = "phone"). Fictional data, simulated Claude; the browser origin is an isolated *.localhost.
const { chromium, devices } = require("playwright");
const fs = require("fs");
const BASE = process.env.BASE || "http://proto.localhost:3977";
const OUT = process.argv[2] || "revision";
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
  const shot = async (name, full = false) => {
    await p.waitForTimeout(450);
    await p.screenshot({ path: `${OUT}/${String(++n).padStart(2, "0")}-${name}.png`, fullPage: full });
  };
  const next = async () => (await p.locator(PHONE ? '[data-testid="mobile-next-label"]' : '[data-testid="next-label"]').innerText()).trim();
  const status = async () => (PHONE ? null : (await p.locator('[data-testid="proposal-status"]').innerText()).trim());
  const body = async () => p.locator("main").innerText();
  const controls = async () => {
    await p.click('[data-testid="controls-open"]');
  };
  const jump = async (step, path) => {
    await controls();
    await p.selectOption("#jump", String(step));
    await p.click('[data-testid="controls-jump"]');
    await p.waitForURL(`**${path}`, { timeout: 30000 });
    await p.waitForTimeout(900);
  };
  const runCase = async (id) => {
    await controls();
    await p.click(`[data-testid="case-${id}"]`);
    await p.waitForTimeout(3500);
  };
  const sim = async (key, on = true) => {
    await controls();
    const c = p.locator(`[data-testid="sim-${key}"]`);
    if ((await c.isChecked()) !== on) await c.click();
    await p.click('[aria-label="Close controls"]');
  };
  const scrollTo = async (sel) => {
    await p.locator(sel).first().scrollIntoViewIfNeeded();
    await p.waitForTimeout(250);
  };

  await p.goto(`${BASE}/prototype`);
  await p.waitForSelector('[data-testid="controls-open"]');

  // Finding 1: answer Claude's question, share it; the card, status, next action and timeline agree.
  await jump(11, "/prototype/okafor/proposal");
  await scrollTo('[data-testid="question-open"]');
  ok("1 question open", await p.isVisible('[data-testid="question-open"]'));
  ok("1 next is Answer Claude's question", (await next()) === "Answer Claude's question", await next());
  await shot("f1-question-open");
  await p.click('[data-testid="question-open"] [data-testid="retain-none"]');
  await p.click('[data-testid="answer-share"]');
  await p.waitForSelector('[data-testid="question-answered"]', { timeout: 10000 });
  await scrollTo('[data-testid="question-answered"]');
  const after1 = await body();
  ok("1 card says Answer shared", await p.isVisible('[data-testid="question-answered"] >> text=Answer shared'));
  ok("1 no outdated question status", !after1.includes("Additional information required"));
  ok("1 next is Continue in Claude", (await next()) === "Continue in Claude", await next());
  if (!PHONE) {
    ok("1 status Awaiting Claude", (await status()) === "Awaiting Claude", await status());
    ok("1 timeline shows update 2 saved", await p.isVisible('aside [data-testid="timeline"] >> text=Update 2 saved by Stratovell'));
  }
  ok("1 one Continue in Claude button", (await p.locator('[data-testid="ask-claude"]').count()) === 1);
  await shot("f1-answer-shared");
  await p.click('[data-testid="ask-claude"]');
  await p.waitForSelector("#review", { timeout: 15000 });
  ok("1 proposal returned", (await next()) === "Review and approve the proposal", await next());

  // Finding 2: keep Apple, NVIDIA and Microsoft while reducing concentration.
  await jump(11, "/prototype/okafor/proposal");
  for (const name of ["Apple Inc.", "NVIDIA Corporation", "Microsoft Corporation"]) await p.click(`[data-testid="question-open"] button:has-text("${name}")`);
  await p.waitForSelector('[data-testid="retain-conflict"]');
  await scrollTo('[data-testid="retain-conflict"]');
  const conflictText = await p.locator('[data-testid="retain-conflict"]').innerText();
  ok("2 conflict explained", conflictText.includes("keep Apple, NVIDIA and Microsoft, 57% of their investments"));
  ok("2 share disabled while it conflicts", await p.isDisabled('[data-testid="answer-share"]'));
  ok("2 picks preserved", (await p.locator('[data-testid="question-open"] button[aria-pressed="true"]').count()) === 3);
  await shot("f2-conflict");
  await p.click('[data-testid="conflict-drop-goal"]');
  await p.waitForSelector('[data-testid="retain-conflict"]', { state: "detached" });
  ok("2 picks still preserved after resolving", (await p.locator('[data-testid="question-open"] button[aria-pressed="true"]').count()) === 3);
  ok("2 share enabled once resolved", await p.isEnabled('[data-testid="answer-share"]'));
  await shot("f2-resolved");
  await p.click('[data-testid="answer-share"]');
  await p.waitForSelector('[data-testid="question-answered"]', { timeout: 10000 });
  await p.click('[data-testid="ask-claude"]');
  await p.waitForSelector("#review", { timeout: 15000 });
  ok("2 proposal keeps the three", (await body()).includes("Keep the company positions"));
  await shot("f2-proposal-keeps-them");

  // Finding 3: version 1 delivered, then the withdrawal becomes 150,000.
  await jump(18, "/prototype/okafor/deliver");
  ok("3 version 1 delivered", (await body()).includes("Documents for version 1"));
  await p.goto(`${BASE}/prototype/okafor/client`);
  await p.waitForSelector('[data-testid="withdrawal-amount"]');
  await p.fill('[data-testid="withdrawal-amount"]', "150000");
  await p.locator('[data-testid="withdrawal-amount"]').blur();
  await p.waitForTimeout(400);
  await p.goto(`${BASE}/prototype/okafor/deliver`);
  await p.waitForSelector('[data-testid="versions"]');
  const d3 = await body();
  ok("3 not shown as delivered", !d3.includes("Documents for version 1") && !d3.includes("Delivered "));
  ok("3 approve version 2 disabled", await p.isDisabled('[data-testid="approve-version"]'));
  ok("3 readiness names the change", await p.isVisible('[data-testid="ready-allocation_current"]'));
  if (!PHONE) ok("3 status Changed since approval", (await status()) === "Changed since approval", await status());
  ok("3 next is Review what changed", (await next()) === "Review what changed", await next());
  await shot("f3-deliver-changed", true);
  await p.click('[data-testid="reprint-1"]');
  await p.waitForSelector('[data-testid="reprint-note"]');
  const dlg = await p.locator('[role="dialog"]').innerText();
  ok("3 reprint is version 1 as approved", dlg.includes("exactly as approved") && dlg.includes("15,000 USD") && !dlg.includes("150,000"));
  await shot("f3-reprint-v1");
  await p.keyboard.press("Escape");
  await p.goto(`${BASE}/prototype/okafor/proposal#changed`);
  await p.waitForSelector('[data-testid="changed"]');
  await scrollTo('[data-testid="changed"]');
  ok("3 change listed", (await p.locator('[data-testid="changed-liquidity"]').innerText()).includes("150,000"));
  await shot("f3-proposal-changed");
  await p.click('[data-testid="share-change"]');
  await p.waitForSelector('[data-testid="ask-claude"]', { timeout: 10000 });
  ok("3 next is Continue in Claude", (await next()) === "Continue in Claude", await next());
  await p.click('[data-testid="ask-claude"]');
  await p.waitForSelector('[data-testid="approve"]', { timeout: 15000 });
  ok("3 revised proposal", (await body()).includes("76 / 18 / 6"));
  await p.click('[data-testid="approve"]');
  await p.click('[data-testid="to-deliver"]');
  await p.waitForSelector('[data-testid="approve-version"]:not([disabled])', { timeout: 10000 });
  ok("3 version 2 offered", (await p.locator('[data-testid="approve-version"]').innerText()).includes("Approve version 2"));
  await p.click('[data-testid="approve-version"]');
  await p.click('[data-testid="generate"]');
  await p.waitForSelector("text=Documents for version 2", { timeout: 15000 });
  ok("3 version 1 still listed", await p.isVisible('[data-testid="version-1"]'));
  if (!PHONE) ok("3 status Delivered", (await status()) === "Delivered", await status());
  await shot("f3-version-2-delivered", true);

  // Finding 4: Claude asks for the withdrawal currency after sharing.
  await runCase("currency-question");
  await p.waitForSelector('[data-testid="question-open"]');
  await scrollTo('[data-testid="question-open"]');
  ok("4 currency question open", (await p.locator('[data-testid="question-open"]').innerText()).includes("Which currency"));
  await shot("f4-currency-question");
  await p.selectOption('[data-testid="question-open"] [data-testid="withdrawal-currency"]', "EUR");
  await p.click('[data-testid="answer-share"]');
  await p.waitForSelector('[data-testid="question-answered"]', { timeout: 10000 });
  ok("4 answer shown from the client record", (await p.locator('[data-testid="question-answered"]').innerText()).includes("EUR"));
  ok("4 next is Continue in Claude", (await next()) === "Continue in Claude", await next());
  await scrollTo('[data-testid="question-answered"]');
  await shot("f4-currency-shared");
  await p.goto(`${BASE}/prototype/okafor/client`);
  await p.waitForSelector('[data-testid="withdrawal-currency"]');
  ok("4 same value on Goals and risk", (await p.locator('[data-testid="withdrawal-currency"]').inputValue()) === "EUR");

  // Finding 5: a saved update whose confirmation is lost, retried without a duplicate.
  await jump(9, "/prototype/okafor/proposal");
  await sim("dropAck");
  await p.locator('[data-testid="consent"]').check();
  await p.click('[data-testid="share-send"]');
  await p.waitForSelector('[data-testid="share-failed"]', { timeout: 10000 });
  ok("5 unconfirmed explained", (await p.locator('[data-testid="share-failed"]').innerText()).includes("never saved twice"));
  await scrollTo('[data-testid="share-failed"]');
  await shot("f5-unconfirmed");
  await p.click('[data-testid="share-send"]');
  await p.waitForSelector('[data-testid="ask-claude"]', { timeout: 10000 });
  ok("5 retry confirmed as update 1", await p.isVisible("text=Update 1 is saved"));
  if (!PHONE) ok("5 timeline says not saved twice", await p.isVisible('aside [data-testid="timeline"] >> text=the retry wasn\'t saved twice'));
  else {
    await p.click("text=Sharing timeline");
    ok("5 timeline says not saved twice", await p.isVisible('details [data-testid="timeline"] >> text=the retry wasn\'t saved twice'));
  }
  await shot("f5-retry-deduplicated", PHONE);

  ok("no page errors", errors.length === 0, errors.join(" | "));
  fs.writeFileSync(`${OUT}/results.txt`, results.join("\n") + "\n");
  console.log(results.join("\n"));
  await b.close();
})().catch((e) => {
  console.error("SCRIPT ERROR", e.message);
  process.exit(1);
});
