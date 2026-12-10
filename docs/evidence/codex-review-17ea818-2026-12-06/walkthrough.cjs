// Codex's re-review of 17ea818, on the fictional Okafor engagement: a second fictional account (Okafor Rollover IRA)
// holds VTI again and BND, both accounts in scope. Claude's side asks with the share's own numbered labels ("Holding 1
// in Account 1 and Account 2"), read from get_scope_overview as a client would, and the visible answer card is checked:
// the rows an advisor can edit, or the clarification. Run on a build of 17ea818 ("prev") and of this branch ("after").
// A scripted MCP test client stands in for Claude (no model, no Anthropic call). Local only: an isolated *.localhost
// origin, PGlite, a throwaway key ring.
const { chromium } = require("playwright");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const OUT = process.argv[2];
const VARIANT = process.argv[3]; // "prev" (17ea818) | "after"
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

// The share's labels as Claude sees them: positions by their fictional statement value, accounts by name label.
async function labelsOf(token) {
  const r = await call(token, "get_scope_overview");
  const o = JSON.parse(r.texts[0]);
  const by = (v) => o.positions.find((p) => JSON.stringify(p.current).includes(String(v)));
  const apple = by(879320), vtiJoint = by(567625), vtiIra = by(120000), bndIra = by(45000);
  return { apple: apple.name, vtiJoint: vtiJoint.name, vtiIra: vtiIra.name, bndIra: bndIra.name, joint: apple.account, ira: bndIra.account };
}

const cases = [
  // [label, question from the labels, expected rows as "TICKER Account" (empty: zero editable rows, asks)]
  ["one-holding-two-accounts", (l) => `What is the cost basis of ${l.apple} in ${l.joint} and ${l.ira}?`, []],
  ["one-holding-both-accounts", (l) => `What is the cost basis of ${l.apple} in both accounts?`, []],
  ["valid-two-pairs", (l) => `What is the cost basis of ${l.apple} in ${l.joint} and ${l.bndIra} in ${l.ira}?`, ["AAPL Okafor Joint Brokerage", "BND Okafor Rollover IRA"]],
  ["valid-both-accounts", (l) => `What is the cost basis of ${l.vtiJoint} and ${l.vtiIra} in both accounts?`, ["VTI Okafor Joint Brokerage", "VTI Okafor Rollover IRA"]],
];

async function main() {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 }, deviceScaleFactor: 2 });
  await ctx.route("https://claude.ai/**", (route) => route.fulfill({ status: 200, contentType: "text/html", body: "<p>Claude (intercepted)</p>" }));
  const page = await ctx.newPage();
  page.on("load", () => page.addStyleTag({ content: "header, .sticky { position: static !important; }" }).catch(() => {}));
  page.on("pageerror", (e) => console.error("PAGEERROR", e.message.slice(0, 400)));
  page.on("dialog", (d) => d.accept());
  page.setDefaultTimeout(30_000);

  await restore(page, "okafor-dup-vti-bnd.json");
  const ws = await storeOf(page);
  const accountName = Object.fromEntries(ws.accounts.map((a) => [a.id, a.name]));
  const describe = (id) => {
    const h = ws.holdings.find((x) => x.id === id);
    return h ? `${h.identifier?.value} ${accountName[h.accountId]}` : `? ${id}`;
  };
  for (const [label, question, want] of cases) {
    const token = await connect(page);
    const l = await labelsOf(token);
    const text = question(l);
    const q = await ask(token, text);
    await openCard(page, q.link);
    const card = page.getByTestId("allocation-question");
    const rows = await page.getByTestId("answer-holding").evaluateAll((els) => els.map((e) => ({ id: e.getAttribute("data-holding-id"), text: e.innerText.replace(/\s+/g, " ").slice(0, 110) })));
    // Anything on the card an advisor could use to record an answer.
    const editable = await card.locator("input, textarea, select").count() + await card.getByRole("button", { name: /^(Save|Unknown)$/ }).count();
    const seen = rows.map((r) => describe(r.id));
    const unclear = (await page.getByTestId("question-answers-unclear").count()) ? collapse(await page.getByTestId("question-answers-unclear").innerText()) : "";
    const cardText = collapse(await card.innerText()).slice(0, 160);
    await card.screenshot({ path: path.join(OUT, `${VARIANT}-${label}.png`) });
    const asks = want.length === 0;
    const pass = JSON.stringify(seen) === JSON.stringify(want) && (asks ? editable === 0 && /isn't held in every account named with it/.test(unclear) : unclear === "" && editable > 0);
    check(`Claude asks \u201c${text}\u201d \u2192 ${asks ? "zero editable rows, asks" : want.join(" + ")}`, pass, { cardText, seen, editable, unclear });
  }

  await browser.close();
  fs.writeFileSync(path.join(OUT, `results-${VARIANT}.json`), JSON.stringify(results, null, 2));
  const failed = results.filter((r) => !r.pass).length;
  console.log(`${results.length - failed} of ${results.length} passed`);
}
main().catch((e) => { console.error(e); process.exit(2); });
