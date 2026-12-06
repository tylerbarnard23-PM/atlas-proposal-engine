// Codex's re-review of 63e6c4f, on the fictional Okafor engagement with a second fictional account (Okafor Rollover IRA)
// holding VTI again, and BND held in both accounts: the rows an advisor actually sees on the answer card for questions
// that pair an investment with an account. Run on a build of 63e6c4f ("prev") and of this branch ("after"). A scripted
// MCP test client stands in for Claude (no model, no Anthropic call). Local only: an isolated *.localhost origin,
// PGlite, a throwaway key ring.
const { chromium } = require("playwright");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const OUT = process.argv[2];
const VARIANT = process.argv[3]; // "prev" (63e6c4f) | "after"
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

const cases = [
  // [label, question, expected rows as "TICKER Account" (empty: no editable rows), clarification expected]
  ["pairing", "What is the cost basis of VTI in the Joint Brokerage and BND in the Rollover IRA?", ["VTI Okafor Joint Brokerage", "BND Okafor Rollover IRA"], null],
  ["apple-in-ira", "What is the cost basis of Apple Inc. in the Rollover IRA?", [], /\u201cApple Inc\. in the Rollover IRA\u201d, and that investment isn't held in the account named with it/],
  ["vti-both-accounts", "What is the cost basis of VTI in both accounts?", ["VTI Okafor Joint Brokerage", "VTI Okafor Rollover IRA"], null],
  ["vti-joint-and-ira", "What is the cost basis of VTI in the Joint Brokerage and the Rollover IRA?", ["VTI Okafor Joint Brokerage", "VTI Okafor Rollover IRA"], null],
  ["unclear-no-account", "What is the cost basis of VTI and BND?", [], /matches more than one account or holding/],
  ["unclear-half-paired", "What is the cost basis of VTI in the Joint Brokerage and BND?", [], /\u201cBND\u201d, and that matches more than one account or holding/],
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
  for (const [label, text, want, says] of cases) {
    const token = await connect(page);
    const q = await ask(token, text);
    await openCard(page, q.link);
    // The editable rows as shown: each row's holding, and its text (name and account as the advisor reads them).
    const rows = await page.getByTestId("answer-holding").evaluateAll((els) => els.map((e) => ({ id: e.getAttribute("data-holding-id"), text: e.innerText.replace(/\s+/g, " ").slice(0, 110) })));
    const seen = rows.map((r) => describe(r.id));
    const accountShown = rows.every((r) => r.text.includes(describe(r.id).split(" ").slice(1).join(" ")));
    const unclear = (await page.getByTestId("question-answers-unclear").count()) ? collapse(await page.getByTestId("question-answers-unclear").innerText()) : "";
    await page.getByTestId("allocation-question").screenshot({ path: path.join(OUT, `${VARIANT}-${label}.png`) });
    const pass = JSON.stringify(seen) === JSON.stringify(want) && accountShown && (says ? says.test(unclear) : unclear === "");
    check(`\u201c${text}\u201d \u2192 ${want.length ? want.join(" + ") : "no editable rows, asks"}`, pass, { seen, rows: rows.map((r) => r.text), unclear });
  }

  await browser.close();
  fs.writeFileSync(path.join(OUT, `results-${VARIANT}.json`), JSON.stringify(results, null, 2));
  const failed = results.filter((r) => !r.pass).length;
  console.log(`${results.length - failed} of ${results.length} passed`);
}
main().catch((e) => { console.error(e); process.exit(2); });
