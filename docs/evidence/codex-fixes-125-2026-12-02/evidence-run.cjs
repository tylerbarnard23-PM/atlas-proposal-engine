// Codex's December 2 re-review of #125 (fe16490): one fictional visitor, in one browser, from the sample to a clarifying
// question, answering it, sharing the updated brief through the share and connector they already have, and back to
// add, approve and download the final PDF. The built app on an isolated *.localhost origin with PGlite; Use in Claude
// switched on for this local check only. Claude can't reach this container, so a scripted MCP test client stands in for
// it (a loopback return address, accepted only on a local check, labelled a test client everywhere). Claude's
// Connectors page is intercepted. Fictional data only.
// Usage: node evidence-run.cjs <outDir>
const { chromium } = require("playwright");
const { execFileSync } = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const OUT = process.argv[2];
const ORIGIN = "http://connector.localhost:3976";
const RAW = "http://127.0.0.1:3976";
const LOOPBACK_CB = "http://127.0.0.1:47999/callback";
const CONNECTORS = "https://claude.ai/customize/connectors";
const QUESTION = "Which holdings carry the most concentration risk for this household?";
const results = [];
const check = (name, pass, detail = "") => {
  results.push({ name, pass: !!pass, detail: typeof detail === "string" ? detail : JSON.stringify(detail) });
  console.log(`${pass ? "PASS" : "FAIL"}  ${name}${detail ? `: ${typeof detail === "string" ? detail : JSON.stringify(detail)}` : ""}`);
};
const shot = (page, name, fullPage = false) => page.screenshot({ path: path.join(OUT, name), fullPage });
const ls = (page, key) => page.evaluate((k) => localStorage.getItem(k), key);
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
const SAMPLE_NAMES = ["cli_blackwell", "acc_ira_jonathan", "Blackwell Biotech Advisors LLC", "Jonathan", "Helena"];

let browser;
let current = null;
(async () => {
  browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 }, deviceScaleFactor: 2, acceptDownloads: true });
  await ctx.grantPermissions(["clipboard-read", "clipboard-write"], { origin: ORIGIN });
  await ctx.route("https://claude.ai/**", (route) => route.fulfill({ status: 200, contentType: "text/html", body: "<title>Connectors</title><p>Claude's Connectors page (intercepted in this test)</p>" }));
  const page = await ctx.newPage();
  current = page;
  page.on("pageerror", (e) => console.error("PAGEERROR", e.message.slice(0, 400)));
  page.on("console", (m) => m.type() === "error" && console.error("CONSOLE", m.text().slice(0, 400)));
  page.setDefaultTimeout(30_000);
  page.on("dialog", (d) => d.accept());

  // 1. The sample proposal, then Stratovell AI with a typed question, then Continue in Claude.
  await page.goto(`${ORIGIN}/`);
  await page.getByTestId("try-sample").click();
  await page.waitForURL(/\/pdf-preview$/);
  await page.getByTestId("sample-banner").waitFor();
  check("1. Try a sample proposal opens the fictional proposal", (await page.getByTestId("sample-banner").innerText()).includes("Sample proposal: a fictional household"));
  await shot(page, "e01-sample-proposal.png");
  await page.goto(`${ORIGIN}/copilot`);
  await page.waitForFunction(() => document.querySelector('[data-testid="proposal-primary"]')?.textContent?.includes("Continue in Claude"));
  await page.locator('textarea[aria-label="Question for Stratovell AI"]').fill(QUESTION);
  await page.getByTestId("proposal-primary").click();
  await page.waitForURL(/\/use-in-claude/);
  await page.getByTestId("use-in-claude-prompt").waitFor();
  const history = await page.evaluate(() => [location.href, document.referrer]);
  check("2. The typed question travels to the prompt but stays out of the URL", !page.url().includes("?") && !history.join(" ").toLowerCase().includes("concentration") && (await page.getByTestId("use-in-claude-prompt").innerText()).endsWith(`Also: ${QUESTION}`), history);
  check("3. Setup names Register automatically for Claude's OAuth client choice", /choose Register automatically, and leave Advanced settings \(OAuth Client ID and Secret\) empty/.test(await page.getByTestId("use-in-claude-steps").innerText()));
  const popup = ctx.waitForEvent("page");
  await page.getByTestId("use-in-claude-open").click();
  const claude = await popup;
  await claude.waitForLoadState();
  check("4. One action opens Claude's Connectors page and copies the address", claude.url() === CONNECTORS && (await page.evaluate(() => navigator.clipboard.readText())) === `${ORIGIN}/api/mcp`);
  await claude.close();
  await shot(page, "e02-use-in-claude.png", true);

  // 2. Claude connects (the test client): consent in this browser, then the first analysis asks a question.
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
  await page.locator("summary", { hasText: "Show the exact data" }).click();
  const exact = await page.getByTestId("connector-exact").innerText();
  const leaked = SAMPLE_NAMES.filter((n) => exact.includes(n));
  check("5. Consent's exact data has no client or account IDs and no names: share-only IDs and labels", leaked.length === 0 && /"client_[0-9a-f]{16}"/.test(exact) && exact.includes('"assetName": "Holding 1"'), leaked);
  await shot(page, "e03-consent.png", true);
  await page.getByTestId("connector-share").click();
  await page.waitForURL((u) => u.host === "127.0.0.1:47999");
  await page.unroute("http://127.0.0.1:47999/**");
  const tok = await api("/api/oauth/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "authorization_code", code: new URL(landed).searchParams.get("code"), code_verifier: verifier, client_id: clientId, redirect_uri: LOOPBACK_CB }).toString() });
  const token = tok.body.access_token;
  const o1 = await call(token, "get_portfolio_overview");
  const s1 = await call(token, "get_scope_overview");
  const seen = o1.texts.join("\n") + s1.texts.join("\n");
  check("6. What the test client reads has no sample names or Stratovell IDs", SAMPLE_NAMES.every((n) => !seen.includes(n)), SAMPLE_NAMES.filter((n) => seen.includes(n)));
  const brief1 = JSON.parse(o1.texts[0]).client.client_brief;
  const ask = await call(token, "propose_allocation", { outcome: "ask_question", headline: "A question before proposing a mix", rationale: "Test client (not Claude): the client's objectives haven't been recorded, so no mix is proposed yet.", question: { text: `Please discuss "${brief1.not_discussed[0]}" with the client and record it.`, decides: "How much risk and how much cash the mix should carry." } });
  const link = linkIn(ask.texts);
  check("7. The first analysis asks a clarifying question; the reply carries this share's review link", ask.isError === false && !!link && JSON.parse(ask.texts[0]).outcome === "ask_question", link);

  // 3. Back in Stratovell: the question, answered and reviewed in Client objectives.
  await page.goto(link);
  await page.locator('[data-testid="proposal-start"][data-step="answer"]').waitFor();
  check("8. The link opens the proposal: Answer the question leads", (await page.getByTestId("proposal-primary").innerText()).includes("Answer the question") && /share the engagement with Claude again to continue/.test(await page.getByTestId("proposal-step-note").innerText()));
  await shot(page, "e04-question.png");
  await page.getByTestId("proposal-primary").click();
  await page.waitForURL(/\/client-objectives#dq-/);
  await page.getByTestId("continue-to-share").waitFor();
  const group = (q) => page.locator(`[role="group"][aria-labelledby="dq-${q}"]`);
  await group("objectives").getByRole("button", { name: "Preserve wealth", exact: true }).click();
  await page.locator("#dq-timeHorizon-years").fill("10");
  await group("liquidity").getByRole("button", { name: "Planned withdrawal", exact: true }).click();
  await page.locator("#dq-liquidity-amount").fill("100000");
  await page.locator("#dq-liquidity-currency").selectOption("USD");
  await group("liquidity-period").getByRole("button", { name: "Within 1 year", exact: true }).click();
  await group("lossWillingness").getByRole("button", { name: "Low", exact: true }).click();
  await group("lossAbility").getByRole("button", { name: "Moderate", exact: true }).click();
  // The engines also need to know whether any holding must be kept before they let one fund a sale.
  await group("securitiesToRetain").getByRole("button", { name: "None", exact: true }).click();
  await page.waitForTimeout(300);
  await page.getByTestId("record-review").click();
  await page.waitForTimeout(300);
  const summary = await page.getByTestId("discovery-summary").innerText();
  check("9. The material answers and the securities to retain are recorded and reviewed in Client objectives", /6 of 10 answered · 6 reviewed/.test(summary), summary);
  check("10. Client objectives' continue link offers to share the updated brief with Claude", (await page.getByTestId("continue-to-share").innerText()).includes("Share the updated brief with Claude"));
  await shot(page, "e05-answered.png");

  // 4. Share the update through the same share (fresh consent), then the test client continues with the same token.
  await page.getByTestId("continue-to-share").click();
  await page.waitForURL(/\/use-in-claude\/share\?share=/);
  await page.getByTestId("share-update-send").waitFor();
  const brief = await page.getByTestId("connector-preview-brief").innerText();
  check("11. Fresh consent shows the reviewed brief that will be shared, nothing withheld", /The reviewed client brief: 6 reviewed answers\./.test(brief) && !/Not shared until reviewed/.test(brief), brief);
  await shot(page, "e06-share-update.png", true);
  await page.getByTestId("share-update-send").click();
  await page.waitForURL((u) => u.pathname === "/copilot" && u.search.startsWith("?share="));
  await page.locator('[data-testid="share-status"][data-state="waiting"]').waitFor();
  check("12. After sharing, the proposal waits for Claude, with the prompt to continue", /I shared an updated engagement in Stratovell/.test(await page.getByTestId("share-status").innerText()) && page.url() === link);
  await shot(page, "e07-waiting.png");

  const o2 = await call(token, "get_portfolio_overview");
  const brief2 = JSON.parse(o2.texts[0]).client.client_brief;
  check("13. With the same token, the test client reads the updated, reviewed brief", o2.status === 200 && brief2.reviewed_answers === 6 && !brief2.not_discussed.includes("Primary objective") && !brief2.not_discussed.includes("Objectives"), { reviewed: brief2.reviewed_answers, not_discussed: brief2.not_discussed });
  const s2 = JSON.parse((await call(token, "get_scope_overview")).texts[0]);
  // The test client's fixed rule: raise USD 10,000 of cash from the largest freely saleable equity position.
  const equities = s2.positions.filter((p) => p.asset_class === "equity" && !p.proposed_only && (p.current ?? 0) > 50_000).sort((a, b) => b.current - a.current);
  let pick = null;
  for (const p of equities.slice(0, 8)) {
    const h = JSON.parse((await call(token, "get_holding", { holding_id: p.holding_id })).texts[0]);
    const holdingInfo = h.holding ?? h;
    if (!holdingInfo.restrictions && !["lockup", "illiquid"].includes(holdingInfo.liquidity)) {
      pick = p;
      break;
    }
  }
  const amount = 10_000;
  const total = s2.totals.current;
  const amounts = Object.fromEntries(s2.allocation.map((a) => [a.asset_class, a.current ?? 0]));
  amounts.equity -= amount;
  amounts.cash = (amounts.cash ?? 0) + amount;
  const classes = Object.keys(amounts).filter((c) => amounts[c] > 0.005 || s2.allocation.some((a) => a.asset_class === c));
  const largest = classes.sort((a, b) => amounts[b] - amounts[a])[0];
  const weights = classes.map((c) => ({ asset_class: c, pct: Math.round((amounts[c] / total) * 1000) / 10 }));
  const rest = weights.filter((w) => w.asset_class !== largest).reduce((s, w) => s + w.pct, 0);
  weights.find((w) => w.asset_class === largest).pct = Math.round((100 - rest) * 10) / 10;
  const decided = await call(token, "propose_allocation", {
    outcome: "propose_changes",
    headline: "Raise USD 10,000 of cash for the planned withdrawal",
    rationale: "Test client (not Claude): a fixed rule raises a small amount of cash from the largest freely saleable equity position for the planned withdrawal.",
    client_basis: [{ question: "liquidity", supports: "The planned withdrawal falls within a year." }],
    proposed_weights: weights,
    alternative: { summary: "Keep today's mix: the withdrawal would then come from selling equities when it falls due." },
    groups: [{ title: "Raise cash from the equity position", rationale: "The proceeds stay as cash in the same account.", legs: [{ holding_id: pick.holding_id, change: "reduce", amount }] }],
  });
  const d2 = JSON.parse(decided.texts[0]);
  check("14. The test client decides again through the same share: a feasible proposed change", decided.isError === false && d2.outcome === "propose_changes" && d2.groups?.[0]?.feasible === true && linkIn(decided.texts) === link, { outcome: d2.outcome, feasible: d2.groups?.[0]?.feasible, reason: d2.groups?.[0]?.not_feasible_reason });

  // 5. Return to the same proposal from Use in Claude's own Review proposal link (an in-app link): review, Add,
  // approve, version and the final PDF.
  await page.goto(`${ORIGIN}/use-in-claude`);
  await page.getByTestId("use-in-claude-review").first().waitFor();
  check("15a. Use in Claude lists this share with its draft returned", (await page.getByTestId("use-in-claude-review").first().getAttribute("href")) === new URL(link).pathname + new URL(link).search);
  await page.getByTestId("use-in-claude-review").first().click();
  await page.waitForURL((u) => u.pathname === "/copilot" && u.search === new URL(link).search);
  await page.locator('[data-testid="proposal-start"][data-step="review"]').waitFor();
  const legText = await page.getByTestId("allocation-group").first().innerText();
  check("15. The same link now opens the new proposal, with the real holding named again", !/Holding \d|Account \d/.test(legText) && /Reduce /.test(legText), legText.split("\n").slice(0, 3).join(" · "));
  await shot(page, "e08-review.png", true);
  await page.getByTestId("allocation-add").first().click();
  await page.locator('[data-testid="proposal-start"][data-step="approve"]').waitFor();
  const sample = JSON.parse(await ls(page, "stratovell-sample-workspace")).state;
  const added = sample.recommendations.filter((r) => r.origin?.source === "test_client");
  const holdingIds = new Set(sample.holdings.map((h) => h.id));
  check("16. Add puts the strategy and its leg in the working draft, unapproved, against the sample's real holding", added.length >= 2 && added.every((r) => !r.approvedByAdvisor) && added.filter((r) => r.relatedHoldingId).every((r) => holdingIds.has(r.relatedHoldingId)), added.map((r) => [r.type, r.relatedHoldingId]));
  await page.getByTestId("proposal-primary").click();
  await page.waitForURL(/\/recommendations/);
  const approve = page.getByRole("button", { name: "Approve", exact: true });
  await approve.first().waitFor();
  while ((await approve.count()) > 0) {
    await approve.first().click();
    await page.waitForTimeout(200);
  }
  await shot(page, "e09-approved.png");
  // The sample's own readiness items: confirm its holding values and its exchange rates.
  await page.goto(`${ORIGIN}/accounts-assets?review=1`);
  await page.waitForTimeout(800);
  // Each value the advisor has checked against its source: the review queue's per-holding Confirm.
  for (let i = 0; i < 40; i++) {
    const btn = page.locator('button[aria-label^="Confirm "]');
    if ((await btn.count()) === 0) break;
    await btn.first().click();
    await page.waitForTimeout(200);
  }
  await page.goto(`${ORIGIN}/market-data`);
  await page.waitForTimeout(800);
  const fx = page.getByRole("button", { name: /Confirm these rates for/ });
  if (await fx.count()) await fx.first().click();
  await page.goto(`${ORIGIN}/review`);
  const approveVersion = page.getByRole("button", { name: /^Approve version/ });
  await approveVersion.waitFor();
  if ((await approveVersion.getAttribute("aria-disabled")) === "true") console.error("READINESS", (await page.locator("main").innerText()).slice(0, 2500));
  await page.locator("#version-note").fill("Fictional approval of the proposal returned through the connector test client.");
  await approveVersion.click();
  await page.getByRole("button", { name: "Issue final PDF" }).first().waitFor();
  const failing = await page.locator("text=/readiness item/").count();
  check("17. The advisor approves a version (every readiness check passes)", failing === 0);
  await shot(page, "e10-version.png");
  const dl = page.waitForEvent("download");
  await page.getByRole("button", { name: "Issue final PDF" }).first().click();
  const download = await dl;
  const pdfPath = path.join(OUT, "e11-final-proposal.pdf");
  await download.saveAs(pdfPath);
  const head = fs.readFileSync(pdfPath).subarray(0, 5).toString();
  const text = execFileSync("pdftotext", ["-layout", pdfPath, "-"], { encoding: "utf8" });
  const version = JSON.parse(await ls(page, "stratovell-sample-workspace")).state.snapshots.at(-1);
  const leg = added.find((r) => r.relatedHoldingId);
  const legName = sample.holdings.find((h) => h.id === leg.relatedHoldingId).assetName;
  check("18. The final PDF downloads: a real PDF from that version, with the approved action on the real holding", head === "%PDF-" && text.replace(/\s+/g, " ").includes(version.fingerprint) && text.includes(legName.slice(0, 20)) && !/Holding \d+\b|Account \d+\b|Active proposal/.test(text), { file: download.suggestedFilename(), fingerprint: version.fingerprint, legName });
  fs.writeFileSync(path.join(OUT, "e11-final-proposal.txt"), text);
  check("19. The visitor's own workspace was never created; everything stayed in the sample", (await ls(page, "atlas-proposal-engine")) === null);

  fs.writeFileSync(path.join(OUT, "results.json"), JSON.stringify(results, null, 1));
  const failed = results.filter((r) => !r.pass).length;
  console.log(`\n${results.length - failed} of ${results.length} checks passed`);
  await browser.close();
  process.exit(failed ? 1 : 0);
})().catch(async (e) => {
  console.error(e);
  try {
    await current?.screenshot({ path: path.join(OUT, "failure.png"), fullPage: true });
    console.error("PAGE", current?.url(), (await current?.locator("main").innerText())?.slice(0, 1200));

  } catch {}
  fs.writeFileSync(path.join(OUT, "results.json"), JSON.stringify(results, null, 1));
  await browser?.close();
  process.exit(2);
});
