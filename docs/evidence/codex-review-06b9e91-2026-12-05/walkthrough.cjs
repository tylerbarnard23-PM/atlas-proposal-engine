// Codex's re-review of 06b9e91, replayed in the browser on the fictional Okafor engagement (Apple's cost basis stored by
// an import as 100.004). A scripted MCP test client stands in for Claude (no model, no Anthropic call). Local only: an
// isolated *.localhost origin, PGlite, a throwaway key ring.
const { chromium } = require("playwright");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const OUT = process.argv[2];
const VARIANT = "after";
const ORIGIN = "http://connector.localhost:3976";
const RAW = "http://127.0.0.1:3976";
const LOOPBACK_CB = "http://127.0.0.1:47999/callback";
const BACKUP = path.join(__dirname, "okafor-backup-subcent.json");
fs.mkdirSync(OUT, { recursive: true });
const results = [];
const check = (name, pass, detail = "") => {
  const d = typeof detail === "string" ? detail : JSON.stringify(detail);
  results.push({ name, pass: !!pass, detail: d });
  console.log(`${pass ? "PASS" : "FAIL"}  ${name}${d ? `: ${d}` : ""}`);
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

async function main() {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 }, deviceScaleFactor: 2 });
  await ctx.route("https://claude.ai/**", (route) => route.fulfill({ status: 200, contentType: "text/html", body: "<p>Claude (intercepted)</p>" }));
  const page = await ctx.newPage();
  page.on("load", () => page.addStyleTag({ content: "header, .sticky { position: static !important; }" }).catch(() => {}));
  page.on("pageerror", (e) => console.error("PAGEERROR", e.message.slice(0, 400)));
  page.on("dialog", (d) => d.accept());
  page.setDefaultTimeout(30_000);

  await page.goto(`${ORIGIN}/settings`);
  await page.getByTestId("backup-file").setInputFiles(BACKUP);
  await page.getByTestId("backup-replace").click();
  await page.getByTestId("backup-message").waitFor();
  const apple0 = (await storeOf(page)).holdings.find((h) => h.assetName === "Apple Inc.").costBasis;
  check("Okafor engagement restored; Apple's imported cost basis is stored as 100.004", apple0 === 100.004, { apple0 });

  // 1. The consent preview and what is shared use the cents value.
  let preview = "", exact = "";
  const t1 = await connect(page, async (p) => {
    preview = collapse(await p.getByTestId("connector-preview-tax-facts").innerText());
    exact = await p.getByTestId("connector-exact").textContent();
    await p.getByTestId("connector-preview").screenshot({ path: path.join(OUT, "01-consent-preview.png") });
  });
  check("Consent preview: Holding 1 cost basis reads USD 100", /Holding 1 cost basis: USD 100(;|\.| )/.test(preview) && !/100\.004/.test(preview), preview.slice(0, 220));
  check("What is shared carries costBasis 100, never 100.004", /"costBasis":\s*100\b(?!\.)/.test(exact) && !/100\.004/.test(exact));
  // 2. Claude's tool reads the same value.
  const scope = JSON.parse((await call(t1, "get_scope_overview")).texts[0]);
  const pos = scope.positions.find((p) => p.name === "Holding 1");
  check("Claude's get_scope_overview: Holding 1 cost_basis 100 USD", pos && pos.cost_basis === 100 && pos.cost_basis_currency === "USD", pos);
  const h1 = JSON.parse((await call(t1, "get_holding", { holding_id: pos.holding_id })).texts[0]);
  check("Claude's get_holding: cost_basis 100, recorded", h1.cost_basis === 100 && h1.cost_basis_status === "recorded", { cost_basis: h1.cost_basis, status: h1.cost_basis_status });

  // 3. "Holding#2" on that share: NVIDIA only.
  const q1 = await ask(t1, "What is the cost basis of Holding#2?");
  check("The test client's Holding#2 question returns a review link", !q1.isError && !!q1.link);
  await openCard(page, q1.link);
  const names1 = await rowNames(page);
  const qText1 = collapse(await page.getByTestId("allocation-question").innerText());
  check("“Holding#2”: the card shows NVIDIA Corporation only, by name", JSON.stringify(names1) === JSON.stringify(["NVIDIA Corporation"]) && /cost basis of NVIDIA Corporation\?/.test(qText1), { names1 });
  await page.getByTestId("allocation-question").screenshot({ path: path.join(OUT, "02-holding-hash-2.png") });

  // 4. "Holding#2 and Holding#9" on a new share: nothing to edit; Holding 9 is named.
  const t2 = await connect(page);
  const q2 = await ask(t2, "What is the cost basis of Holding#2 and Holding#9?");
  await openCard(page, q2.link);
  const names2 = await rowNames(page);
  const unclear = (await page.getByTestId("question-answers-unclear").count()) ? collapse(await page.getByTestId("question-answers-unclear").innerText()) : "";
  check("“Holding#2 and Holding#9”: no editable rows; the card asks about Holding 9 first", names2.length === 0 && /Holding#9/.test(unclear) && /Holding 9 wasn't in what you shared/.test(unclear), { names2, unclear });
  await page.getByTestId("allocation-question").screenshot({ path: path.join(OUT, "03-holding-hash-9.png") });

  // 5. The card and the answer check use the same cents: confirming 100 isn't an answer; the raw record stays until then.
  const t3 = await connect(page);
  const q3 = await ask(t3, "What is the cost basis of Holding 1?");
  await openCard(page, q3.link);
  const apple = page.locator('[data-testid="answer-holding"]', { hasText: "Apple" });
  const onFile = collapse(await apple.getByTestId("answer-holding-on-file").innerText());
  check("Answer card: Apple's cost basis on file reads $100.00", /\$100\.00/.test(onFile) && !/100\.004/.test(onFile), onFile);
  await apple.getByRole("button", { name: /change/i }).click();
  const prefill = await apple.getByTestId("answer-holding-input").inputValue();
  check("Change is prefilled with 100 (the cents value)", prefill === "100", { prefill });
  await page.getByTestId("question-answers").screenshot({ path: path.join(OUT, "04-card-cents.png") });
  await apple.getByTestId("answer-holding-save").click();
  await page.waitForTimeout(500);
  const shareBtn = await page.getByTestId("question-share-answer").count();
  const apple1 = (await storeOf(page)).holdings.find((h) => h.assetName === "Apple Inc.").costBasis;
  check("Saving 100 records 100 and is no answer (no Share answer with Claude)", apple1 === 100 && shareBtn === 0, { apple1, shareBtn });

  // 6. Add holding refuses a sub-cent amount before it reaches the store.
  await page.goto(`${ORIGIN}/accounts-assets`);
  await page.getByRole("button", { name: "Add holding" }).first().click();
  const field = (label) => page.getByText(label, { exact: true }).locator("xpath=..").locator("input").first();
  await field("Asset name *").fill("Fictional Test Fund");
  await field("Cost basis (optional)").fill("10.005");
  const drawer = page.locator("div.fixed.inset-0.z-50");
  const saveBtn = drawer.getByRole("button", { name: "Add holding", exact: true });
  const disabledBad = await saveBtn.isDisabled();
  const alert = await page.getByRole("alert").filter({ hasText: "at most two decimal places" }).count();
  await drawer.locator("div.p-5").screenshot({ path: path.join(OUT, "05-add-holding-subcent.png") });
  await field("Cost basis (optional)").fill("10.05");
  const enabledGood = !(await saveBtn.isDisabled());
  check("Add holding: 10.005 disables Add holding with the format shown; 10.05 enables it", disabledBad && alert > 0 && enabledGood, { disabledBad, alert, enabledGood });

  await browser.close();
  fs.writeFileSync(path.join(OUT, "results.json"), JSON.stringify(results, null, 2));
  const failed = results.filter((r) => !r.pass).length;
  console.log(`${results.length - failed} of ${results.length} passed`);
  process.exit(failed ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(2); });
