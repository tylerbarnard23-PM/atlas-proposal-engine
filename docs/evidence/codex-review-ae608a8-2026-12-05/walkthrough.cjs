// Codex's re-review of ae608a8, the two browser-visible cases on the fictional Okafor engagement: value-review Undo after
// a later cost-basis answer, and a duplicate ticker named with its account. Run on a build of ae608a8 ("prev") and of
// this branch ("after"). A scripted MCP test client stands in for Claude (no model, no Anthropic call). Local only: an
// isolated *.localhost origin, PGlite, a throwaway key ring.
const { chromium } = require("playwright");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const OUT = process.argv[2];
const VARIANT = process.argv[3]; // "prev" (ae608a8) | "after"
const AFTER = VARIANT === "after";
const ORIGIN = "http://connector.localhost:3976";
const RAW = "http://127.0.0.1:3976";
const LOOPBACK_CB = "http://127.0.0.1:47999/callback";
fs.mkdirSync(OUT, { recursive: true });
const results = [];
const check = (name, pass, detail = "") => {
  const d = typeof detail === "string" ? detail : JSON.stringify(detail);
  results.push({ variant: VARIANT, name, pass: !!pass, detail: d });
  console.log(`${pass ? "PASS" : "FAIL"}  [${VARIANT}] ${name}${d ? `: ${d}` : ""}`);
};
const collapse = (s) => s.replace(/\s+/g, " ");
const api = async (p, init = {}) => {
  const r = await fetch(RAW + p, init);
  const text = await r.text();
  let body = null;
  try { body = JSON.parse(text); } catch {}
  return { status: r.status, body, text };
};
let rpc = 0;
const call = async (token, name, args = {}) => {
  const r = await api("/api/mcp", { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, body: JSON.stringify({ jsonrpc: "2.0", id: ++rpc, method: "tools/call", params: { name, arguments: args } }) });
  return { isError: r.body?.result?.isError, texts: (r.body?.result?.content ?? []).map((c) => c.text) };
};
const linkIn = (texts) => (texts.join("\n").match(/http:\/\/connector\.localhost:3976\/copilot\?share=[\w-]+/) ?? [])[0];
async function connect(page, onConsent = async () => {}) {
  const reg = await api("/api/oauth/register", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ client_name: "Fictional MCP test client", redirect_uris: [LOOPBACK_CB] }) });
  const clientId = reg.body.client_id;
  const verifier = crypto.randomBytes(32).toString("base64url");
  const challenge = crypto.createHash("sha256").update(verifier).digest("base64url");
  let landed = null;
  await page.route("http://127.0.0.1:47999/**", (route) => { landed = route.request().url(); return route.fulfill({ status: 200, contentType: "text/html", body: "<p>Test client callback</p>" }); });
  await page.goto(`${ORIGIN}/oauth/authorize?${new URLSearchParams({ response_type: "code", client_id: clientId, redirect_uri: LOOPBACK_CB, state: "fictional-state", code_challenge: challenge, code_challenge_method: "S256", resource: `${ORIGIN}/api/mcp` })}`);
  await page.getByTestId("connector-share").waitFor();
  await onConsent(page);
  await page.getByTestId("connector-share").click();
  await page.waitForURL((u) => u.host === "127.0.0.1:47999");
  await page.unroute("http://127.0.0.1:47999/**");
  const tok = await api("/api/oauth/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "authorization_code", code: new URL(landed).searchParams.get("code"), code_verifier: verifier, client_id: clientId, redirect_uri: LOOPBACK_CB }).toString() });
  return tok.body.access_token;
}
async function ask(token, text) {
  await call(token, "get_portfolio_overview");
  await call(token, "get_scope_overview");
  const r = await call(token, "propose_allocation", { outcome: "ask_question", headline: "A question before proposing a mix", rationale: "Its answer decides the mix.", question: { text, decides: "Whether to rebalance now or later." } });
  return { ...r, link: linkIn(r.texts) };
}
const storeOf = async (page) => {
  const ws = JSON.parse(await page.evaluate(() => localStorage.getItem(Object.keys(localStorage).find((k) => /workspace|atlas/i.test(k) && !/sample|parked|share/i.test(k)))));
  return ws.state ?? ws;
};
const rowNames = (page) => page.getByTestId("answer-holding").evaluateAll((els) => els.map((e) => e.querySelector("span span")?.textContent));
async function openCard(page, link) {
  await page.goto(link);
  await page.getByTestId("allocation-question").waitFor();
  await page.waitForTimeout(1200);
}


async function restore(page, file) {
  await page.goto(`${ORIGIN}/settings`);
  await page.getByTestId("backup-file").setInputFiles(path.join(__dirname, file));
  await page.getByTestId("backup-replace").click();
  await page.getByTestId("backup-message").waitFor();
}
const apple = async (page) => (await storeOf(page)).holdings.find((h) => h.assetName === "Apple Inc.");

// The later cost-basis answer. The answer card lives on Stratovell AI, and leaving this page drops value review's Undo,
// so the answer is written in this page through the store action the mounted value-review table already holds (the
// same store the card writes to): upsertHolding on ae608a8, patchHolding on this branch. Test harness only.
async function recordLaterBasis(page, amount) {
  return page.evaluate((amount) => {
    const el = [...document.querySelectorAll("*")].find((x) => x.childElementCount === 0 && x.textContent === "Confirm holding values");
    let f = el[Object.keys(el).find((k) => k.startsWith("__reactFiber$"))];
    while (f) {
      const fns = [];
      for (let h = f.memoizedState, i = 0; h && typeof h === "object" && "next" in h && i < 80; h = h.next, i++) if (typeof h.memoizedState === "function") fns.push(h.memoizedState);
      if (fns.length) {
        // The holding as the store holds it now (persisted on every write).
        const key = Object.keys(localStorage).find((k) => /workspace|atlas/i.test(k) && !/sample|parked|share/i.test(k));
        const ws = JSON.parse(localStorage.getItem(key));
        const a = (ws.state ?? ws).holdings.find((h) => h.assetName === "Apple Inc.");
        const patch = fns.find((fn) => fn.length === 2 && !/advisorVerification/.test(fn.toString()));
        if (patch) return { via: "patchHolding", ok: patch(a.id, { costBasis: amount }) };
        const upsert = fns.find((fn) => fn.length === 1);
        return { via: "upsertHolding", ok: upsert({ ...a, costBasis: amount }) };
      }
      f = f.return;
    }
    return { via: null, ok: false };
  }, amount);
}

async function undoCase(page, file, label) {
  await restore(page, file);
  await page.goto(`${ORIGIN}/accounts-assets`);
  await page.getByText("Confirm holding values", { exact: true }).waitFor();
  const before = await apple(page);
  // 1. Correct Apple's value in value review.
  await page.getByTitle("Click to correct this value").filter({ hasText: "$879,320.00" }).click();
  const box = page.getByRole("textbox", { name: "Corrected value" });
  await box.fill("900000");
  await box.press("Enter");
  await page.waitForTimeout(400);
  const corrected = await apple(page);
  // 2. A later answer: cost basis 150.00.
  const wrote = await recordLaterBasis(page, 150);
  await page.waitForTimeout(400);
  const answered = await apple(page);
  // 3. Undo the correction.
  const undoBtn = page.getByRole("button", { name: "Undo Apple Inc." });
  const undoBefore = await undoBtn.count();
  await undoBtn.click();
  await page.waitForTimeout(600);
  const after = await apple(page);
  const undoAfter = await undoBtn.count();
  // The value-review card, from its title to Apple's row (the first row).
  const card = page.getByText("Confirm holding values", { exact: true }).locator("xpath=ancestor::div[.//button[@title='Click to correct this value']][1]");
  await card.scrollIntoViewIfNeeded();
  const b = await card.boundingBox();
  await page.screenshot({ path: path.join(OUT, `${VARIANT}-undo-${label}.png`), fullPage: true, clip: { x: b.x, y: b.y + (await page.evaluate(() => window.scrollY)), width: b.width, height: Math.min(b.height, 420) } });
  const detail = {
    original: { value: before.nativeMarketValue, source: before.valuationSource.kind, quoteType: before.quoteType, basis: before.costBasis },
    corrected: { value: corrected.nativeMarketValue, basis: corrected.costBasis },
    later: { ...wrote, basis: answered.costBasis },
    afterUndo: { value: after.nativeMarketValue, source: after.valuationSource.kind, quoteType: after.quoteType, basis: after.costBasis, undoShown: undoAfter > 0 },
  };
  const valuationBack = after.nativeMarketValue === before.nativeMarketValue && after.valuationSource.kind === before.valuationSource.kind && after.quoteType === before.quoteType && after.advisorVerification === before.advisorVerification;
  check(`Undo, original basis ${label}: the original valuation and the newer 150.00 basis both survive`, corrected.nativeMarketValue === 900000 && answered.costBasis === 150 && undoBefore === 1 && valuationBack && after.costBasis === 150 && undoAfter === 0, detail);
}

async function main() {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 }, deviceScaleFactor: 2 });
  await ctx.route("https://claude.ai/**", (route) => route.fulfill({ status: 200, contentType: "text/html", body: "<p>Claude (intercepted)</p>" }));
  const page = await ctx.newPage();
  page.on("load", () => page.addStyleTag({ content: "header, .sticky { position: static !important; }" }).catch(() => {}));
  page.on("pageerror", (e) => console.error("PAGEERROR", e.message.slice(0, 400)));
  page.on("dialog", (d) => d.accept());
  page.setDefaultTimeout(30_000);

  // Finding 1: Undo, with Apple's original basis 100.00 and 100.004 (an import).
  await undoCase(page, "okafor-undo-100.json", "100.00");
  await undoCase(page, "okafor-undo-100004.json", "100.004");

  // Finding 2: VTI held in the joint brokerage and in a fictional rollover IRA, both in scope.
  await restore(page, "okafor-dup-vti.json");
  const JOINT_VTI = (await storeOf(page)).holdings.find((h) => h.identifier?.value === "VTI" && h.accountId !== "acc_fict_ira01").id;
  const cases = [
    ["joint", "What is the cost basis of Vanguard Total Stock Market ETF (VTI) in the Joint Brokerage?"],
    ["joint-full", "What is the cost basis of Vanguard Total Stock Market ETF (VTI) in the Okafor Joint Brokerage?"],
    ["ambiguous", "What is the cost basis of Vanguard Total Stock Market ETF (VTI)?"],
  ];
  for (const [label, text] of cases) {
    const token = await connect(page);
    const q = await ask(token, text);
    await openCard(page, q.link);
    const rows = await page.getByTestId("answer-holding").evaluateAll((els) => els.map((e) => ({ id: e.getAttribute("data-holding-id"), text: e.innerText.replace(/\s+/g, " ").slice(0, 90) })));
    const unclear = (await page.getByTestId("question-answers-unclear").count()) ? collapse(await page.getByTestId("question-answers-unclear").innerText()) : "";
    await page.getByTestId("allocation-question").screenshot({ path: path.join(OUT, `${VARIANT}-vti-${label}.png`) });
    if (label === "ambiguous") check(`“${text}”: no editable rows; the card asks which one`, rows.length === 0 && /matches more than one account or holding/.test(unclear), { rows, unclear });
    else check(`“${text}”: only the joint account's VTI is offered`, rows.length === 1 && rows[0].id === JOINT_VTI && /Okafor Joint Brokerage/.test(rows[0].text), { rows, unclear });
  }

  await browser.close();
  fs.writeFileSync(path.join(OUT, `results-${VARIANT}.json`), JSON.stringify(results, null, 2));
  const failed = results.filter((r) => !r.pass).length;
  console.log(`${results.length - failed} of ${results.length} passed`);
}
main().catch((e) => { console.error(e); process.exit(2); });
