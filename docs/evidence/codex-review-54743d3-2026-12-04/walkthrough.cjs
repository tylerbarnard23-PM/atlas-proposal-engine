// Codex's review of 54743d3, replayed in the browser on the fictional Okafor engagement: restore it, share it with the
// connector's test client (a scripted stand-in for Claude, not a model), have the client ask the owner's live question,
// answer it in Stratovell and share the answer back; then the client asks the two questions from Codex's check, and the
// advisor records a tax treatment and opens the proposal PDF. Run against a local build of the PR head before the fixes
// ("prev", 54743d3) and after them ("after").
// Local only: an isolated *.localhost origin, PGlite, a throwaway key ring; no Anthropic call, no production.
const { chromium, devices } = require("playwright");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const OUT = process.argv[2];
const VARIANT = process.argv[3]; // "prev" | "after"
const AFTER = VARIANT === "after";
const ORIGIN = "http://connector.localhost:3976";
const RAW = "http://127.0.0.1:3976";
const LOOPBACK_CB = "http://127.0.0.1:47999/callback";
const BACKUP = path.join(__dirname, "okafor-backup.json");
const QUESTION = "Is Account 1 taxable or tax-deferred, and roughly what is the cost basis (or unrealized gain) on Holdings 1–4?";
fs.mkdirSync(OUT, { recursive: true });

const results = [];
const check = (name, pass, detail = "") => {
  const d = typeof detail === "string" ? detail : JSON.stringify(detail);
  results.push({ variant: VARIANT, name, pass: !!pass, detail: d });
  console.log(`${pass ? "PASS" : "FAIL"}  [${VARIANT}] ${name}${d ? `: ${d}` : ""}`);
};
const shot = (page, name, opts = {}) => page.screenshot({ path: path.join(OUT, `${VARIANT}-${name}.png`), ...opts });
const collapse = (s) => s.replace(/\s+/g, " ");
const api = async (p, init = {}) => {
  const r = await fetch(RAW + p, init);
  const text = await r.text();
  let body = null;
  try {
    body = JSON.parse(text);
  } catch {}
  return { status: r.status, body, text };
};
let rpc = 0;
const call = async (token, name, args = {}) => {
  const r = await api("/api/mcp", { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, body: JSON.stringify({ jsonrpc: "2.0", id: ++rpc, method: "tools/call", params: { name, arguments: args } }) });
  return { status: r.status, isError: r.body?.result?.isError, texts: (r.body?.result?.content ?? []).map((c) => c.text) };
};
const linkIn = (texts) => (texts.join("\n").match(/http:\/\/connector\.localhost:3976\/copilot\?share=[\w-]+/) ?? [])[0];
const step = (page) => page.getByTestId("proposal-start").getAttribute("data-step");

async function connect(page, onConsent) {
  const reg = await api("/api/oauth/register", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ client_name: "Fictional MCP test client", redirect_uris: [LOOPBACK_CB] }) });
  const clientId = reg.body.client_id;
  const verifier = crypto.randomBytes(32).toString("base64url");
  const challenge = crypto.createHash("sha256").update(verifier).digest("base64url");
  let landed = null;
  await page.route("http://127.0.0.1:47999/**", (route) => {
    landed = route.request().url();
    return route.fulfill({ status: 200, contentType: "text/html", body: "<p>Test client callback (stand-in for Claude)</p>" });
  });
  await page.goto(`${ORIGIN}/oauth/authorize?${new URLSearchParams({ response_type: "code", client_id: clientId, redirect_uri: LOOPBACK_CB, state: "fictional-state", code_challenge: challenge, code_challenge_method: "S256", resource: `${ORIGIN}/api/mcp` })}`);
  await page.getByTestId("connector-share").waitFor();
  await onConsent(page);
  await page.getByTestId("connector-share").click();
  await page.waitForURL((u) => u.host === "127.0.0.1:47999");
  await page.unroute("http://127.0.0.1:47999/**");
  const tok = await api("/api/oauth/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "authorization_code", code: new URL(landed).searchParams.get("code"), code_verifier: verifier, client_id: clientId, redirect_uri: LOOPBACK_CB }).toString() });
  return tok.body.access_token;
}


async function askAgain(token, text) {
  await call(token, "get_portfolio_overview");
  await call(token, "get_scope_overview");
  const r = await call(token, "propose_allocation", { outcome: "ask_question", headline: "A question before proposing a mix", rationale: "Its answer decides the mix.", question: { text, decides: "Whether to rebalance now or later." } });
  return { ...r, link: linkIn(r.texts) };
}
const storeOf = async (page) => {
  const ws = JSON.parse(await page.evaluate(() => localStorage.getItem(Object.keys(localStorage).find((k) => /workspace|atlas/i.test(k) && !/sample|parked|share/i.test(k)))));
  return ws.state ?? ws;
};

async function main() {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 }, deviceScaleFactor: 2 });
  await ctx.route("https://claude.ai/**", (route) => route.fulfill({ status: 200, contentType: "text/html", body: "<title>Claude</title><p>Claude (intercepted in this test)</p>" }));
  const page = await ctx.newPage();
  // Evidence shots only: the sticky top bar would cover the top of tall element screenshots.
  page.on("load", () => page.addStyleTag({ content: "header, .sticky { position: static !important; }" }).catch(() => {}));
  page.on("pageerror", (e) => console.error("PAGEERROR", e.message.slice(0, 400)));
  page.on("dialog", (d) => d.accept());
  page.setDefaultTimeout(30_000);

  // 1. Restore the fictional Okafor engagement (Settings → Restore from backup). Microsoft's basis is on file.
  await page.goto(`${ORIGIN}/settings`);
  await page.getByTestId("backup-file").setInputFiles(BACKUP);
  await page.getByTestId("backup-replace").click();
  await page.getByTestId("backup-message").waitFor();
  check("Okafor engagement restored", /restored|replaced/i.test(await page.getByTestId("backup-message").innerText()));

  // 2. Share with the test client; it asks the owner's live question.
  const token = await connect(page, async () => {});
  const first = await askAgain(token, QUESTION);
  check("The test client's question returns a review link", !first.isError && !!first.link);
  await page.goto(first.link);
  const card = page.getByTestId("question-answers");
  await card.waitFor();
  await page.waitForTimeout(1200);
  const names = await card.getByTestId("answer-holding").evaluateAll((els) => els.map((e) => e.querySelector("span span")?.textContent));
  check("The card shows Account 1 and Holdings 1–4 by name", JSON.stringify(names) === JSON.stringify(["Apple Inc.", "NVIDIA Corporation", "Microsoft Corporation", "Vanguard Total Stock Market ETF"]), names);

  // Finding 4 (share button): nothing answered yet, so no Share answer with Claude.
  const shareBtn = await card.getByTestId("question-share-answer").count();
  check(AFTER ? "Before any answer, there is no Share answer with Claude button" : "(prev) Before any answer", AFTER ? shareBtn === 0 : true, { shareButtons: shareBtn, step: await step(page) });

  // Finding 5: a mistyped amount. "1,50" on Apple.
  const apple = card.locator('[data-testid="answer-holding"]', { hasText: "Apple" });
  await apple.getByTestId("answer-holding-input").fill("1,50");
  await apple.getByTestId("answer-holding-save").click();
  await page.waitForTimeout(400);
  const appleText = collapse(await apple.innerText());
  const stA = await storeOf(page);
  const appleBasis = stA.holdings.find((x) => x.assetName === "Apple Inc.").costBasis;
  if (AFTER) check("“1,50” is refused with the expected format; nothing is saved", appleBasis === undefined && /Enter an amount like 312,500 or 312500\.50/.test(appleText), { appleBasis, appleText: appleText.slice(0, 200) });
  else check("(prev) “1,50” is saved as $150", appleBasis === 150, { appleBasis });
  await apple.screenshot({ path: path.join(OUT, `${VARIANT}-01-mistyped-amount.png`) });
  if (!AFTER) {
    // Put it right on the previous build so the rest of the run matches.
    await apple.getByRole("button", { name: "Change" }).click();
  }
  await apple.getByTestId("answer-holding-input").fill("312,500");
  await apple.getByTestId("answer-holding-save").click();
  await card.getByTestId("answer-account-select").selectOption("taxable");
  await card.getByTestId("answer-account-save").click();
  await card.locator('[data-testid="answer-holding"]', { hasText: "NVIDIA" }).getByTestId("answer-holding-unknown").click();
  await page.waitForTimeout(600);
  check("Answered: Taxable, Apple $312,500, NVIDIA Unknown; the step is Share answer with Claude", (await step(page)) === "share_answer", await step(page));
  await card.screenshot({ path: path.join(OUT, `${VARIANT}-02-answered.png`) });

  // Share answer: the summary is the answer (Microsoft's basis was already shared, so it isn't listed as one).
  await card.getByTestId("question-share-answer").click();
  await card.getByTestId("share-answer-summary").waitFor();
  const summary = collapse(await card.getByTestId("share-answer-summary").innerText());
  if (AFTER) check("The answer summary lists what was answered, not what Claude already had", /Taxable/.test(summary) && /312,500/.test(summary) && /NVIDIA/.test(summary) && !/Microsoft/.test(summary), summary);
  await card.getByTestId("share-update").screenshot({ path: path.join(OUT, `${VARIANT}-03-share-answer.png`) });
  const shareId = new URL(first.link).searchParams.get("share");
  await page.getByTestId("share-update-send").click();
  await page.waitForURL((u) => u.searchParams.get("share") === shareId);
  await page.getByTestId("share-status").waitFor();
  const scope = JSON.parse((await call(token, "get_scope_overview")).texts[0]);
  const pos = Object.fromEntries(scope.positions.filter((p) => !p.proposed_only).map((p) => [p.name, [p.cost_basis_status, p.cost_basis]]));
  check("Claude's tools read the shared answer (no retyping)", scope.scope_accounts[0].tax_treatment === "taxable" && JSON.stringify(pos["Holding 1"]) === JSON.stringify(["recorded", 312500]) && pos["Holding 2"][0] === "unknown", { account: scope.scope_accounts[0].tax_treatment, h1: pos["Holding 1"], h2: pos["Holding 2"] });

  // Finding 4 (routing): a retirement question stays on the discovery path.
  const retire = await askAgain(token, "When will you retire and begin withdrawals from the IRA?");
  await page.goto(retire.link);
  await page.getByTestId("allocation-question").waitFor();
  await page.waitForTimeout(1200);
  const selectors = await page.getByTestId("answer-account-select").count();
  const qText = collapse(await page.getByTestId("allocation-question").innerText());
  if (AFTER) check("The retirement question opens no tax selector and leads to Client objectives", selectors === 0 && (await page.getByTestId("question-answers").count()) === 0 && /Client objectives/.test(qText), { selectors, qText: qText.slice(0, 260) });
  else check("(prev) The retirement question opens the tax answer card (the IRA word routes it there)", (await page.getByTestId("question-answers").count()) > 0, { card: collapse(await page.getByTestId("question-answers").innerText()).slice(0, 160) });
  await page.getByTestId("allocation-question").screenshot({ path: path.join(OUT, `${VARIANT}-04-retirement-question.png`) });

  // Finding 1: "Holdings 2 and 99" (there is no Holding 99 in the share).
  // One decision per share until it's updated: the test client is connected again, through a new share, for this one.
  const token2 = await connect(page, async () => {});
  const mixed = await askAgain(token2, "What is the cost basis of Holdings 2 and 99?");
  await page.goto(mixed.link);
  await page.getByTestId("allocation-question").waitFor();
  await page.waitForTimeout(1200);
  const rowsShown = await page.getByTestId("answer-holding").evaluateAll((els) => els.map((e) => e.querySelector("span span")?.textContent));
  if (AFTER) {
    const unclear = collapse(await page.getByTestId("question-answers-unclear").innerText());
    check("“Holdings 2 and 99”: no rows to edit; the card names Holding 99 and asks for clarification", rowsShown.length === 0 && /Holdings 2 and 99/.test(unclear) && /Holding 99 wasn't in what you shared/.test(unclear), { rowsShown, unclear });
    check("The step says what needs clarifying", /clarif/i.test(await page.getByTestId("proposal-start").innerText()));
  } else check("(prev) “Holdings 2 and 99” shows NVIDIA only and drops 99 silently", JSON.stringify(rowsShown) === JSON.stringify(["NVIDIA Corporation"]), rowsShown);
  await page.getByTestId("allocation-question").screenshot({ path: path.join(OUT, `${VARIANT}-05-holdings-2-and-99.png`) });

  // Finding 3: the advisor records the account as tax-exempt; the proposal PDF's accounts table.
  await page.goto(`${ORIGIN}/accounts-assets`);
  await page.getByTestId("account-tax-treatment").locator("select").selectOption("tax_exempt");
  await page.waitForTimeout(400);
  const st = await storeOf(page);
  await page.goto(`${ORIGIN}/proposal-pdf/${st.proposal.id}`);
  const appendix = page.locator("section, div").filter({ hasText: /^A2/ }).filter({ hasText: "Appendix — Accounts" }).last();
  await page.getByText("Appendix — Accounts").first().waitFor();
  const row = page.locator("tr", { hasText: "Okafor Joint Brokerage" }).last();
  await row.scrollIntoViewIfNeeded();
  const rowText = collapse(await row.innerText());
  if (AFTER) check("The PDF's accounts table says Brokerage · Tax-exempt, never Taxable Brokerage", /Brokerage · Tax-exempt/.test(rowText) && !/Taxable/.test(rowText), rowText);
  else check("(prev) The PDF says Taxable Brokerage for an account recorded tax-exempt", /Taxable Brokerage/.test(rowText), rowText);
  await row.locator("xpath=ancestor::table[1]").screenshot({ path: path.join(OUT, `${VARIANT}-06-pdf-accounts.png`) });
  void appendix;

  fs.writeFileSync(path.join(OUT, `${VARIANT}-results.json`), JSON.stringify(results, null, 1));
  await browser.close();
}

main().catch((e) => {
  console.error(e);
  fs.writeFileSync(path.join(OUT, `${VARIANT}-results.json`), JSON.stringify(results, null, 1));
  process.exit(1);
});
