// Advisor UX phase 1 walkthrough on the fictional Okafor engagement: restore it, share it with the connector's test
// client (a scripted stand-in for Claude, not a model), have the client ask the owner's live question, then answer it
// in Stratovell and share the answer back. Run against a local build of main ("before") and of the branch ("after").
// Local only: an isolated *.localhost origin, PGlite, a throwaway key ring; no Anthropic call, no production.
const { chromium, devices } = require("playwright");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const OUT = process.argv[2];
const VARIANT = process.argv[3]; // "before" | "after"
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

  // 1. Restore the fictional Okafor engagement (Settings → Restore from backup).
  await page.goto(`${ORIGIN}/settings`);
  await page.getByTestId("backup-file").setInputFiles(BACKUP);
  await page.getByTestId("backup-replace").click();
  await page.getByTestId("backup-message").waitFor();
  const msg = await page.getByTestId("backup-message").innerText();
  check("Okafor engagement restored", /restored|replaced/i.test(msg), msg.slice(0, 160));

  // 2. Accounts & Assets: the source of the statement's holdings, and the account's tax treatment.
  await page.goto(`${ORIGIN}/accounts-assets`);
  await page.getByText("Okafor Joint Brokerage").first().waitFor();
  await page.waitForTimeout(600);
  const assets = collapse(await page.locator("main").innerText());
  if (VARIANT === "after") {
    check("Holdings read from the statement say Statement · Nov 30, 2026, not MANUAL", (await page.getByTestId("holding-source-statement").count()) >= 8 && !/\bMANUAL\b/i.test(assets.replace(/Manual valuation/g, "")), { statementBadges: await page.getByTestId("holding-source-statement").count() });
    check("The account shows its tax treatment as not recorded (nothing inferred from Brokerage)", (await page.getByTestId("account-tax-treatment").getAttribute("data-status")) === "not_recorded");
  } else {
    check("(before) Holdings read from the statement show MANUAL", /\bManual\b/i.test(assets));
  }
  await shot(page, "01-accounts-assets");

  // 3. Stratovell AI before sharing: the status badge.
  await page.goto(`${ORIGIN}/copilot`);
  await page.getByTestId("proposal-start").waitFor();
  await page.waitForTimeout(1200);
  const badge = await page.getByTestId("copilot-mode").innerText().catch(() => "(none)");
  check(VARIANT === "after" ? "Badge before any share: Use in Claude · not shared yet" : "(before) Badge before any share", VARIANT === "after" ? /not shared yet/i.test(badge) : true, badge);
  await shot(page, "02-copilot-badge-unshared", { clip: { x: 0, y: 0, width: 1360, height: 420 } });

  // 4. Share with the test client; it reads the scope and asks the owner's live question.
  const token = await connect(page, async () => {});
  const scope1 = JSON.parse((await call(token, "get_scope_overview")).texts[0]);
  check("The test client sees the account as Account 1", scope1.scope_accounts?.[0]?.name === "Account 1", scope1.scope_accounts?.[0]);
  if (VARIANT === "after") check("Before answering, the shared tax treatment is not_recorded (never inferred from brokerage)", scope1.scope_accounts[0].tax_treatment === "not_recorded", scope1.scope_accounts[0]);
  await call(token, "get_portfolio_overview");
  const asked = await call(token, "propose_allocation", { outcome: "ask_question", headline: "A question before proposing a mix", rationale: "The tax treatment and embedded gains decide how much can be moved without a tax cost.", question: { text: QUESTION, decides: "Whether to rebalance by selling the concentrated positions or by directing new money." } });
  const link = linkIn(asked.texts);
  check("The test client's question is accepted and returns a review link", !asked.isError && !!link, asked.texts.join(" ").slice(0, 200));

  // 5. The review link: Claude's question on Stratovell AI.
  await page.goto(link);
  await page.getByTestId("allocation-question").waitFor();
  await page.waitForTimeout(1500);
  const badge2 = await page.getByTestId("copilot-mode").innerText().catch(() => "(none)");
  check(VARIANT === "after" ? "Badge with the share live: Claude connected" : "(before) Badge with the share live", VARIANT === "after" ? /Claude connected/i.test(badge2) : true, badge2);
  await shot(page, "03-question-top", { clip: { x: 0, y: 0, width: 1360, height: 900 } });
  await page.getByTestId("allocation-question").scrollIntoViewIfNeeded();
  await shot(page, "04-question", { fullPage: false });
  const qText = collapse(await page.getByTestId("allocation-question").innerText());
  if (VARIANT === "before") {
    check("(before) The question sends the advisor to Client objectives, with no field for it", /Record and review the answer in Client objectives/.test(qText), qText.slice(0, 300));
    await page.getByTestId("allocation-question").screenshot({ path: path.join(OUT, `${VARIANT}-05-question-card.png`) });
    fs.writeFileSync(path.join(OUT, `${VARIANT}-results.json`), JSON.stringify(results, null, 1));
    await browser.close();
    return;
  }

  // 6. After: the answer card beside the account and the four named holdings.
  const card = page.getByTestId("question-answers");
  await card.waitFor();
  const holdings = await card.getByTestId("answer-holding").evaluateAll((els) => els.map((e) => e.querySelector("span span")?.textContent));
  check("The card shows Claude's account and Holdings 1–4 by name", (await card.getByTestId("answer-account").count()) === 1 && JSON.stringify(holdings) === JSON.stringify(["Apple Inc.", "NVIDIA Corporation", "Microsoft Corporation", "Vanguard Total Stock Market ETF"]), holdings);
  const msftOnFile = collapse(await card.locator('[data-testid="answer-holding"]', { hasText: "Microsoft" }).innerText());
  check("A fact already on file is shown, not asked again (Microsoft: $402,000)", /On file: \$402,000/.test(msftOnFile), msftOnFile);
  check("The primary step is Answer the question", (await step(page)) === "answer");
  await card.screenshot({ path: path.join(OUT, `${VARIANT}-05-question-card.png`) });

  // The primary action leads to the card.
  await page.getByTestId("proposal-primary").click();
  await page.waitForTimeout(600);
  // Known answer: taxable. Known cost basis: Apple. Unknown: NVIDIA. Left for later: VTI.
  await card.getByTestId("answer-account-select").selectOption("taxable");
  await card.getByTestId("answer-account-save").click();
  const apple = card.locator('[data-testid="answer-holding"]', { hasText: "Apple" });
  await apple.getByTestId("answer-holding-input").fill("312,500");
  await apple.getByTestId("answer-holding-save").click();
  await card.locator('[data-testid="answer-holding"]', { hasText: "NVIDIA" }).getByTestId("answer-holding-unknown").click();
  await page.waitForTimeout(500);
  const cardText = collapse(await card.innerText());
  check("Answers saved beside their rows: Taxable, $312,500, Unknown; one still to answer", /On file: Taxable · reviewed/.test(cardText) && /On file: \$312,500/.test(cardText) && /Unknown \(recorded by you\)/.test(cardText) && /1 still to answer/.test(cardText), cardText.slice(0, 600));
  const ws = JSON.parse(await page.evaluate(() => localStorage.getItem(Object.keys(localStorage).find((k) => /workspace|atlas/i.test(k) && !/sample|parked|share/i.test(k)))));
  const st = ws.state ?? ws;
  const acc = st.accounts.find((a) => a.name === "Okafor Joint Brokerage");
  const h = (n) => st.holdings.find((x) => x.assetName === n);
  check("Saved to the records themselves (the account and holdings Holdings and the proposal read)", acc.taxTreatment?.value === "taxable" && acc.type === "brokerage" && h("Apple Inc.").costBasis === 312500 && !!h("NVIDIA Corporation").costBasisUnknown && h("Microsoft Corporation").costBasis === 402000, { tax: acc.taxTreatment, apple: h("Apple Inc.").costBasis, nvda: h("NVIDIA Corporation").costBasisUnknown });
  await page.waitForTimeout(300);
  check("The primary step is now Share answer with Claude", (await step(page)) === "share_answer");
  check("No second, competing update notice above", (await page.locator('[data-testid="share-status"][data-state="stale"]').count()) === 0);
  await card.screenshot({ path: path.join(OUT, `${VARIANT}-06-answered.png`) });

  // 7. Share answer with Claude: what will be shared, then send it through the same share.
  await card.getByTestId("question-share-answer").click();
  await card.getByTestId("share-answer-summary").waitFor();
  const panel = collapse(await card.getByTestId("share-update").innerText());
  check(
    "The share panel lists the answer in this workspace's names and the preview lists the tax facts by label",
    /Okafor Joint Brokerage, tax treatment: Taxable/.test(panel) && /Apple Inc\., cost basis: \$312,500/.test(panel) && /NVIDIA Corporation, cost basis: Unknown/.test(panel) && /Account 1 tax treatment: Taxable/.test(panel) && /never the account's registration/.test(panel),
    panel.slice(0, 700)
  );
  check("One sentence says to return to the same Claude conversation and ask it to continue", /Then, in the same Claude conversation, ask:/.test(panel));
  await card.getByTestId("share-update").screenshot({ path: path.join(OUT, `${VARIANT}-07-share-answer.png`) });
  const shareId = new URL(link).searchParams.get("share");
  await page.getByTestId("share-update-send").click();
  await page.waitForURL((u) => u.searchParams.get("share") === shareId);
  await page.getByTestId("share-status").waitFor();
  await page.waitForTimeout(800);
  const status = await page.getByTestId("share-status").getAttribute("data-state");
  check("After sharing: the same share, waiting for Claude, with the continue prompt", status === "waiting", { status, text: (await page.getByTestId("share-status").innerText()).slice(0, 240) });
  await shot(page, "08-shared-waiting", { clip: { x: 0, y: 0, width: 1360, height: 700 } });

  // 8. The test client reads the answers with its own tools, through the same token.
  const scope2 = JSON.parse((await call(token, "get_scope_overview")).texts[0]);
  const pos = Object.fromEntries(scope2.positions.filter((p) => !p.proposed_only).map((p) => [p.name, [p.cost_basis_status, p.cost_basis]]));
  check("Claude's tools read the answer: Account 1 taxable; Holdings 1–4 recorded, unknown, recorded, not recorded", scope2.scope_accounts[0].tax_treatment === "taxable" && JSON.stringify([pos["Holding 1"], pos["Holding 2"], pos["Holding 3"], pos["Holding 4"]]) === JSON.stringify([["recorded", 312500], ["unknown", null], ["recorded", 402000], ["not_recorded", null]]), { account: scope2.scope_accounts[0], pos });

  // 9. Accounts & Assets reads the same records.
  await page.goto(`${ORIGIN}/accounts-assets`);
  await page.getByTestId("account-tax-treatment").waitFor();
  check("Accounts & Assets shows the same tax treatment", (await page.getByTestId("account-tax-treatment").getAttribute("data-status")) === "recorded" && (await page.getByTestId("account-tax-treatment").locator("select").inputValue()) === "taxable");
  await shot(page, "09-accounts-after", { clip: { x: 0, y: 0, width: 1360, height: 900 } });

  fs.writeFileSync(path.join(OUT, `${VARIANT}-results.json`), JSON.stringify(results, null, 1));
  await browser.close();
}

main().catch((e) => {
  console.error(e);
  fs.writeFileSync(path.join(OUT, `${VARIANT}-results.json`), JSON.stringify(results, null, 1));
  process.exit(1);
});
