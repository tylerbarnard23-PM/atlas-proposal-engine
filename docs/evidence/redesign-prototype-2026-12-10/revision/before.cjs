// "Before" evidence: the three reviewed cases replayed on the prototype at a5b4615 (desktop). Fictional data, simulated Claude.
const { chromium } = require("playwright");
const fs = require("fs");
const BASE = process.env.BASE || "http://before.localhost:3978";
const OUT = process.argv[2] || "before";
fs.mkdirSync(OUT, { recursive: true });
(async () => {
  const b = await chromium.launch();
  const p = await (await b.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  const log = [];
  let n = 0;
  const shot = async (name, full = false) => { await p.waitForTimeout(500); await p.screenshot({ path: `${OUT}/${String(++n).padStart(2, "0")}-${name}.png`, fullPage: full }); };
  const rail = async () => (await p.locator('aside').first().innerText().catch(() => "")).split("\n").filter(Boolean).slice(0, 2).join(": ");
const pill = async () => (await p.locator('aside').first().innerText().catch(() => "")).match(/Proposal\n([^\n]+)/)?.[1] ?? "";
  const jump = async (step, path) => {
    await p.click('[data-testid="controls-open"]');
    await p.selectOption("#jump", String(step));
    await p.click('[data-testid="controls-jump"]');
    await p.waitForURL(`**${path}`, { timeout: 30000 });
    await p.waitForTimeout(1200);
  };
  const has = async (t) => (await p.locator("main").innerText()).includes(t);
  await p.goto(`${BASE}/prototype`);
  await p.waitForSelector('[data-testid="controls-open"]');

  // Finding 1
  await jump(11, "/prototype/okafor/proposal");
  await p.click('[data-testid="retain-none"]');
  await p.click('[data-testid="answer-share"]');
  await p.waitForTimeout(3000);
  await p.locator("#question").scrollIntoViewIfNeeded();
  log.push(`F1 after sharing: question card still says "Additional information required": ${await has("Additional information required")}`);
  log.push(`F1 after sharing: rail: ${await rail()}; proposal status: ${await pill()}`);
  await shot("f1-after-share");

  // Finding 2
  await jump(11, "/prototype/okafor/proposal");
  for (const name of ["Apple Inc.", "NVIDIA Corporation", "Microsoft Corporation"]) await p.click(`#question button:has-text("${name}")`);
  log.push(`F2 three retained: share enabled before sending: ${await p.isEnabled('[data-testid="answer-share"]')}`);
  await p.click('[data-testid="answer-share"]');
  await p.waitForTimeout(3000);
  log.push(`F2 sent: next action: ${await rail()}`);
  if (await p.isVisible('[data-testid="ask-claude"]')) {
    await p.click('[data-testid="ask-claude"]');
    await p.waitForTimeout(4000);
    const m = (await p.locator("main").innerText()).match(/[^\n]*(conflict|refused|couldn't|doesn't support)[^\n]*/i);
    log.push(`F2 Claude result: ${m ? m[0] : "(no refusal text)"}`);
    log.push(`F2 next action after refusal: ${await rail()}`);
  }
  await shot("f2-after-send", true);

  // Finding 3
  await jump(17, "/prototype/okafor/deliver");
  log.push("F3 starting point: version 1 approved (journey step 17), documents not yet generated");
  await p.goto(`${BASE}/prototype/okafor/client`);
  await p.waitForSelector('[data-testid="withdrawal-amount"]');
  await p.fill('[data-testid="withdrawal-amount"]', "150000");
  await p.locator('[data-testid="withdrawal-amount"]').blur();
  await p.waitForTimeout(500);
  await p.goto(`${BASE}/prototype/okafor/deliver`);
  await p.waitForTimeout(1500);
  const t = await p.locator("main").innerText();
  log.push(`F3 after 15,000 -> 150,000: page still shows generated documents: ${/Delivered|Documents for/.test(t)}; mentions the change: ${/changed/i.test(t)}; next action: ${await rail()}`);
  log.push(`F3 proposal status in the rail: ${await pill()}`);
  await shot("f3-after-change", true);
  fs.writeFileSync(`${OUT}/results.txt`, log.join("\n") + "\n");
  console.log(log.join("\n"));
  await b.close();
})();
