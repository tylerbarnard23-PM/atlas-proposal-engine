// Recommendation builder (7 December 2026): Keep current or Move toward my model, on the same scope, model and funding
// rules. Fictional one-account workspace (tests/support/allocationFixture.ts, "growth" brief: 70 / 25 / 5) with the
// model 60 / 30 / 10 and draft actions seeded into the working draft. Isolated *.localhost origins; in-memory browser
// profiles; no AI, connector or network call.
// Usage: node walkthrough.cjs <outDir> <workspace.json> [port]
const { chromium } = require("playwright");
const fs = require("node:fs");
const path = require("node:path");
const [OUT, WS_FILE, PORT = "3981"] = process.argv.slice(2);
const WORKSPACE = fs.readFileSync(WS_FILE, "utf8");
const KEY = "atlas-proposal-engine";
const ACC = "acc_alloc_taxable";
const results = [];
const check = (name, pass, detail = "") => {
  const d = typeof detail === "string" ? detail : JSON.stringify(detail);
  results.push({ name, pass: !!pass, detail: d });
  console.log(`${pass ? "PASS" : "FAIL"}  ${name}${d ? `: ${d}` : ""}`);
};
const squash = (t) => String(t).replace(/\s+/g, " ").trim();
const T = "2026-11-27T12:00:00Z";
const recOf = (id, patch) => ({ id, title: id, type: "increase", currency: "USD", rationale: "Fictional rationale.", priority: "medium", status: "draft", includeInPdf: true, approvedByAdvisor: false, createdAt: T, updatedAt: T, relatedAccountId: ACC, actionAmountUnit: "amount", ...patch });
const trim = (n) => recOf("rec_trim", { type: "reduce", title: `Trim ${n.toLocaleString("en-US")} from the equity fund`, relatedHoldingId: "h_alloc_equity_fund", actionAmount: n });
const bonds = (n) => recOf("rec_bonds", { title: `Add ${n.toLocaleString("en-US")} to the core bond fund`, relatedHoldingId: "h_alloc_core_bond_fund", actionAmount: n });
function seeded(recs) {
  const w = JSON.parse(WORKSPACE);
  w.state.recommendations = recs;
  w.state.workingDraft.targets = { equity: 60, fixed_income: 30, cash: 10 };
  w.state.workingDraft.memberIds = recs.map((r) => r.id);
  return JSON.stringify(w);
}
async function open(browser, name, ws, viewport = { width: 1360, height: 900 }) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 2 });
  await ctx.addInitScript(([k, v]) => {
    if (!sessionStorage.getItem("seeded")) {
      localStorage.setItem(k, v);
      sessionStorage.setItem("seeded", "1");
    }
  }, [KEY, ws]);
  const page = await ctx.newPage();
  page.setDefaultTimeout(30_000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto(`http://${name}.localhost:${PORT}/recommendations`, { waitUntil: "networkidle" });
  return { ctx, page, errors };
}
const side = async (page, id) => squash(await page.getByTestId(`kom-${id}`).innerText());

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();

  // A. A funded draft that reaches the model.
  {
    const { ctx, page, errors } = await open(browser, "kom-funded", seeded([trim(50000), bonds(25000)]));
    const scope = squash(await page.getByTestId("kom-scope").innerText());
    check("both sides share one scope and model, from the working draft", scope.startsWith("Same scope and funding rules on both sides: Fictional Taxable Account.") && scope.includes("“Working draft”"), scope);
    const keep = await side(page, "keep");
    const move = await side(page, "move");
    check("Keep current: today's weights, 10.0 points off the model, cash unchanged, nothing to fund",
      /Equity 70\.0% 60\.0% Fixed Income 25\.0% 30\.0% Cash & Equivalents 5\.0% 10\.0% Off your model: 10\.0 percentage points Cash: Fictional Taxable Account \$25,000\.00 Funding: nothing to fund\./i.test(keep), keep);
    check("Move toward my model: the draft's 2 actions reach 60 / 30 / 10, cash $25,000.00 → $50,000.00, funded",
      /2 actions: Trim 50,000 from the equity fund; Add 25,000 to the core bond fund/.test(move) && /Equity 60\.0% 60\.0% Fixed Income 30\.0% 30\.0% Cash & Equivalents 10\.0% 10\.0% Off your model: 0\.0 percentage points Cash: Fictional Taxable Account \$25,000\.00 → \$50,000\.00 Funding: funded within each account's cash\./i.test(move), move);
    await page.getByTestId("keep-or-move").scrollIntoViewIfNeeded();
    await page.screenshot({ path: path.join(OUT, "01-funded-draft.png") });
    // Keep current holdings, from the panel: #130's reasoned Keep current editor opens; nothing is saved yet.
    await page.getByTestId("kom-keep-current").click();
    const drawer = page.locator("div.fixed.inset-0.z-50");
    await drawer.waitFor();
    const title = await drawer.locator("input").first().inputValue();
    const saved = await page.evaluate((k) => JSON.parse(localStorage.getItem(k)).state.recommendations.length, KEY);
    check("Keep current holdings opens the reasoned Keep current editor; nothing is saved yet", title === "Keep current holdings" && saved === 2 && (await drawer.getByRole("checkbox").first().isDisabled()), { title, saved });
    await page.screenshot({ path: path.join(OUT, "02-keep-current-from-panel.png") });
    check("no page errors (funded)", errors.length === 0, errors.slice(0, 2));
    await ctx.close();
  }

  // B. An underfunded draft: Move names the account and its shortfall; Keep stays funded.
  {
    const { ctx, page, errors } = await open(browser, "kom-short", seeded([bonds(40000)]));
    const move = await side(page, "move");
    check("underfunded draft: Move shows the account's cash going negative and its shortfall",
      move.includes("Cash & Equivalents −3.0% 10.0% Off your model: 13.0 percentage points Cash: Fictional Taxable Account $25,000.00 → −$15,000.00 Fictional Taxable Account short $15,000.00.") && (await page.getByTestId("kom-move").getAttribute("data-funded")) === "no", move.slice(-160));
    check("Keep current stays funded", (await page.getByTestId("kom-keep").getAttribute("data-funded")) === "yes");
    await page.getByTestId("keep-or-move").scrollIntoViewIfNeeded();
    await page.screenshot({ path: path.join(OUT, "03-underfunded-draft.png") });
    check("no page errors (underfunded)", errors.length === 0, errors.slice(0, 2));
    await ctx.close();
  }

  // C. Phone width: the two sides stack with no horizontal page scroll.
  {
    const { ctx, page } = await open(browser, "kom-phone", seeded([trim(50000), bonds(25000)]), { width: 390, height: 844 });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    check("phone: no horizontal page scroll", overflow <= 0, { overflow });
    await page.getByTestId("kom-move").scrollIntoViewIfNeeded();
    await page.screenshot({ path: path.join(OUT, "04-phone.png") });
    await ctx.close();
  }

  await browser.close();
  const passed = results.filter((r) => r.pass).length;
  fs.writeFileSync(path.join(OUT, "results.json"), JSON.stringify(results, null, 2));
  console.log(`${passed}/${results.length} passed`);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
