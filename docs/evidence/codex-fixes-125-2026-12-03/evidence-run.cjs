// #123, Codex's re-review of d2945da on #125: Stop sharing and Share the update act on the share being viewed, and
// stopping it clears its unadded draft at once.
//   A, B, C. As recorded in ../codex-fixes-125-2026-12-02b, rerun unchanged as a regression check.
//   D. Codex's case 1: the PDF issued with share A, a newer share B for the same proposal, A's review link reopened.
//      The main Stop sharing button stops A; B stays usable.
//   E. Two shares with returned drafts. Viewing A, Stop in A's own row clears A's draft at once; B stays usable.
//   F. Two shares. Viewing A, the main Share the update sends to A, not the newer B. Stopping B keeps A's draft
//      usable; after Add, stopping A clears the draft and keeps the added actions.
// The built app on an isolated *.localhost origin with PGlite; Use in Claude switched on for this local check only.
// Claude can't reach this container, so a scripted MCP test client stands in for it (a loopback return address,
// accepted only on a local check, labelled a test client everywhere). Claude's pages are intercepted. Fictional data.
// Usage: node evidence-run.cjs <outDir> <desktop|phone>
const { chromium, devices } = require("playwright");
const { execFileSync } = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const OUT = process.argv[2];
const DEVICE = process.argv[3] === "phone" ? "phone" : "desktop";
const P = DEVICE === "phone" ? "p" : "d";
const ORIGIN = "http://connector.localhost:3976";
const RAW = "http://127.0.0.1:3976";
const LOOPBACK_CB = "http://127.0.0.1:47999/callback";
const CONNECTORS = "https://claude.ai/customize/connectors";
const SAMPLE_NAMES = ["cli_blackwell", "acc_ira_jonathan", "Blackwell Biotech Advisors LLC", "Jonathan", "Helena"];
const results = [];
const check = (name, pass, detail = "") => {
  const d = typeof detail === "string" ? detail : JSON.stringify(detail);
  results.push({ device: DEVICE, name, pass: !!pass, detail: d });
  console.log(`${pass ? "PASS" : "FAIL"}  [${DEVICE}] ${name}${d ? `: ${d}` : ""}`);
};
const shot = async (page, name, fullPage = false) => (/^[def]\d/.test(name) ? page.screenshot({ path: path.join(OUT, `${P}-${name}`), fullPage }) : undefined);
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
const step = (page) => page.getByTestId("proposal-start").getAttribute("data-step");
const waitStep = (page, key) => page.locator(`[data-testid="proposal-start"][data-step="${key}"]`).waitFor();

async function newVisitor(browser) {
  const opts = DEVICE === "phone" ? { ...devices["iPhone 13"], acceptDownloads: true } : { viewport: { width: 1360, height: 900 }, deviceScaleFactor: 1, acceptDownloads: true };
  const ctx = await browser.newContext(opts);
  await ctx.grantPermissions(["clipboard-read", "clipboard-write"], { origin: ORIGIN });
  await ctx.route("https://claude.ai/**", (route) => route.fulfill({ status: 200, contentType: "text/html", body: "<title>Claude</title><p>Claude (intercepted in this test)</p>" }));
  const page = await ctx.newPage();
  page.on("pageerror", (e) => console.error("PAGEERROR", e.message.slice(0, 400)));
  page.setDefaultTimeout(30_000);
  page.on("dialog", (d) => d.accept());
  return { ctx, page };
}

/** The test client connects: registration, then consent in the visitor's browser, then the token. */
async function connect(page, check2) {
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
  await check2(page);
  await page.getByTestId("connector-share").click();
  await page.waitForURL((u) => u.host === "127.0.0.1:47999");
  await page.unroute("http://127.0.0.1:47999/**");
  const tok = await api("/api/oauth/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "authorization_code", code: new URL(landed).searchParams.get("code"), code_verifier: verifier, client_id: clientId, redirect_uri: LOOPBACK_CB }).toString() });
  return tok.body.access_token;
}

/** The test client's fixed rule (not analysis): raise USD 10,000 of cash from the largest freely saleable equity position. */
async function proposeCash(token, title) {
  const s = JSON.parse((await call(token, "get_scope_overview")).texts[0]);
  const equities = s.positions.filter((p) => p.asset_class === "equity" && !p.proposed_only && (p.current ?? 0) > 50_000).sort((a, b) => b.current - a.current);
  let pick = null;
  for (const p of equities.slice(0, 8)) {
    const h = JSON.parse((await call(token, "get_holding", { holding_id: p.holding_id })).texts[0]);
    const info = h.holding ?? h;
    if (!info.restrictions && !["lockup", "illiquid"].includes(info.liquidity)) {
      pick = p;
      break;
    }
  }
  const amount = 10_000;
  const total = s.totals.current;
  const amounts = Object.fromEntries(s.allocation.map((a) => [a.asset_class, a.current ?? 0]));
  amounts.equity -= amount;
  amounts.cash = (amounts.cash ?? 0) + amount;
  const classes = Object.keys(amounts).filter((c) => amounts[c] > 0.005 || s.allocation.some((a) => a.asset_class === c));
  const largest = classes.sort((a, b) => amounts[b] - amounts[a])[0];
  const weights = classes.map((c) => ({ asset_class: c, pct: Math.round((amounts[c] / total) * 1000) / 10 }));
  const rest = weights.filter((w) => w.asset_class !== largest).reduce((x, w) => x + w.pct, 0);
  weights.find((w) => w.asset_class === largest).pct = Math.round((100 - rest) * 10) / 10;
  return call(token, "propose_allocation", {
    outcome: "propose_changes",
    headline: title ?? "Raise USD 10,000 of cash for the planned withdrawal",
    rationale: "Test client (not Claude): a fixed rule raises a small amount of cash from the largest freely saleable equity position for the planned withdrawal.",
    client_basis: [{ question: "liquidity", supports: "The planned withdrawal falls within a year." }],
    proposed_weights: weights,
    alternative: { summary: "Keep today's mix: the withdrawal would then come from selling equities when it falls due." },
    groups: [{ title: title ?? "Raise cash from the equity position", rationale: "The proceeds stay as cash in the same account.", legs: [{ holding_id: pick.holding_id, change: "reduce", amount }] }],
  });
}

async function journeyA(browser) {
  const { ctx, page } = await newVisitor(browser);
  // 1. The landing page: one action for a new visitor.
  await page.goto(`${ORIGIN}/`);
  await page.getByTestId("try-sample").waitFor();
  const actions = await page.locator('main a:not([href^="#"]), main button, header a:not([href^="#"]), header button').count();
  check("A1. A new visitor sees one action: Try with a sample", actions === 1 && (await page.getByTestId("try-sample").innerText()).trim() === "Try with a sample", { actions });
  await shot(page, "a01-landing.png");
  await page.getByTestId("try-sample").click();
  await page.waitForURL(/\/copilot$/);
  await waitStep(page, "claude");
  const client = await page.getByTestId("proposal-client").innerText();
  check("A2. It opens Stratovell AI on the fictional client, objectives reviewed, with one primary action: Connect Claude", /\(fictional sample\)/.test(client) && /10 of 10 objectives reviewed/.test(client) && (await page.getByTestId("proposal-primary").count()) === 1 && (await page.getByTestId("proposal-primary").innerText()).includes("Connect Claude"), client);
  const navAi = await page.locator('a[href="/copilot"]', { hasText: "Stratovell AI" }).count();
  const oldLinks = await page.locator('a[href^="/use-in-claude"]').count();
  check("A3. One menu entry, Stratovell AI; nothing links to the old Use in Claude page", navAi >= 1 && oldLinks === 0 && (await page.locator("nav").filter({ hasText: "Use in Claude" }).count()) === 0, { navAi, oldLinks });
  const other = page.getByTestId("proposal-other-options");
  check("A4. The API-key option sits under Other connection options, collapsed", (await other.locator("summary").innerText()).trim() === "Other connection options" && !(await other.evaluate((d) => d.open)));
  check("A5. Nothing shared yet: the connection steps are open, with the connector's address", (await page.getByTestId("use-in-claude-steps").evaluate((d) => d.open)) && (await page.getByTestId("use-in-claude-url").inputValue()) === `${ORIGIN}/api/mcp` && /Nothing shared from this browser/.test(await page.getByTestId("claude-connection-state").innerText()));
  await shot(page, "a02-stratovell-ai.png", true);
  const popup = ctx.waitForEvent("page");
  await page.getByTestId("proposal-primary").click();
  const claude = await popup;
  await claude.waitForLoadState();
  check("A6. Connect Claude opens Claude's Connectors page and copies the address", claude.url() === CONNECTORS && (await page.evaluate(() => navigator.clipboard.readText())) === `${ORIGIN}/api/mcp`);
  await claude.close();

  // 2. Claude (the test client) connects; explicit consent in this browser.
  const token = await connect(page, async (p) => {
    const brief = await p.getByTestId("connector-preview-brief").innerText();
    await p.locator("summary", { hasText: "Show the exact data" }).click();
    const exact = await p.getByTestId("connector-exact").innerText();
    const leaked = SAMPLE_NAMES.filter((n) => exact.includes(n));
    check("A7. Consent comes first: the reviewed brief, nothing withheld, and no names or IDs in the exact data", /The reviewed client brief: 10 reviewed answers\./.test(brief) && !/Not shared until reviewed/.test(brief) && leaked.length === 0, { brief: brief.slice(0, 120), leaked });
    await shot(p, "a03-consent.png", true);
  });
  await page.goto(`${ORIGIN}/copilot`);
  await waitStep(page, "ask_claude");
  const stop = page.getByTestId("use-in-claude-stop");
  check("A8. Back on Stratovell AI: Copy the prompt for Claude leads; the share is listed with Stop sharing visible", (await page.getByTestId("proposal-primary").innerText()).includes("Copy the prompt for Claude") && (await stop.count()) === 1 && (await stop.isVisible()));
  await page.getByTestId("proposal-primary").click();
  check("A9. The prompt is copied for Claude", (await page.evaluate(() => navigator.clipboard.readText())) === "Prepare an allocation proposal with Stratovell for the engagement I shared.");
  await shot(page, "a04-shared.png", true);

  // 3. First visit: the reviewed brief is enough for a proposal, no clarifying question.
  const o = JSON.parse((await call(token, "get_portfolio_overview")).texts[0]);
  const decided = await proposeCash(token);
  const d = JSON.parse(decided.texts[0]);
  const link = linkIn(decided.texts);
  check("A10. With the reviewed brief, the test client proposes a feasible change on the first visit", o.client.client_brief.reviewed_answers === 10 && decided.isError === false && d.outcome === "propose_changes" && d.groups?.[0]?.feasible === true && !!link, { reviewed: o.client.client_brief.reviewed_answers, outcome: d.outcome });
  await page.reload();
  await waitStep(page, "open_review");
  const reviewHref = await page.getByTestId("proposal-primary").getAttribute("href");
  check("A11. Stratovell AI notices the returned draft: Review Claude's proposal opens this share's own link", reviewHref === new URL(link).pathname + new URL(link).search, reviewHref);
  await page.getByTestId("proposal-primary").click();
  await page.waitForURL((u) => u.search === new URL(link).search);
  await waitStep(page, "review");
  const legText = await page.getByTestId("allocation-group").first().innerText();
  check("A12. The proposal shows with the real holding named again", !/Holding \d|Account \d/.test(legText) && /Reduce /.test(legText), legText.split("\n").slice(0, 2).join(" · "));
  await shot(page, "a05-review.png", true);
  await page.getByTestId("allocation-add").first().click();
  await waitStep(page, "approve");
  const sample = JSON.parse(await ls(page, "stratovell-sample-workspace")).state;
  const added = sample.recommendations.filter((r) => r.origin?.source === "test_client");
  check("A13. Add puts the proposal in the working draft, unapproved; the next step is Review and approve", added.length >= 2 && added.every((r) => !r.approvedByAdvisor));

  // 4. Approval, then the PDF, each led from Stratovell AI.
  await page.getByTestId("proposal-primary").click();
  await page.waitForURL(/\/recommendations/);
  const approve = page.getByRole("button", { name: "Approve", exact: true });
  await approve.first().waitFor();
  while ((await approve.count()) > 0) {
    await approve.first().click();
    await page.waitForTimeout(200);
  }
  await page.goto(`${ORIGIN}/copilot`);
  await page.getByTestId("proposal-start").waitFor();
  await waitStep(page, "issue");
  check("A14. After approval, Stratovell AI leads to Approve the version and issue the PDF", (await page.getByTestId("proposal-primary").getAttribute("href")) === "/review");
  await shot(page, "a06-issue.png");
  // The sample's own readiness items: confirm its holding values and its exchange rates.
  await page.goto(`${ORIGIN}/accounts-assets?review=1`);
  await page.waitForTimeout(800);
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
  await page.goto(`${ORIGIN}/copilot`);
  await waitStep(page, "issue");
  await page.getByTestId("proposal-primary").click();
  await page.waitForURL(/\/review/);
  const approveVersion = page.getByRole("button", { name: /^Approve version/ });
  await approveVersion.waitFor();
  await page.locator("#version-note").fill("Fictional approval of the proposal returned through the connector test client.");
  await approveVersion.click();
  await page.getByRole("button", { name: "Issue final PDF" }).first().waitFor();
  check("A15. The advisor approves a version (every readiness check passes)", (await page.locator("text=/readiness item/").count()) === 0);
  const dl = page.waitForEvent("download");
  await page.getByRole("button", { name: "Issue final PDF" }).first().click();
  const download = await dl;
  const pdfPath = path.join(require("node:os").tmpdir(), `${P}-a07-final-proposal.pdf`);
  await download.saveAs(pdfPath);
  const text = execFileSync("pdftotext", ["-layout", pdfPath, "-"], { encoding: "utf8" });
  const after = JSON.parse(await ls(page, "stratovell-sample-workspace")).state;
  const version = after.snapshots.at(-1);
  const leg = added.find((r) => r.relatedHoldingId);
  const legName = after.holdings.find((h) => h.id === leg.relatedHoldingId).assetName;
  check("A16. Issue final PDF downloads a real PDF of that version, with the approved action on the real holding", fs.readFileSync(pdfPath).subarray(0, 5).toString() === "%PDF-" && text.replace(/\s+/g, " ").includes(version.fingerprint) && text.includes(legName.slice(0, 20)) && !/Holding \d+\b|Account \d+\b|Active proposal/.test(text), { legName, fingerprint: version.fingerprint });

  // 5. Issued: Stratovell AI leads to Stop sharing, and the token stops working.
  await page.goto(`${ORIGIN}/copilot`);
  await waitStep(page, "stop_sharing");
  await shot(page, "a08-stop.png", true);
  await page.getByTestId("proposal-primary").click();
  await waitStep(page, "claude");
  const after401 = await api("/api/mcp", { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, body: JSON.stringify({ jsonrpc: "2.0", id: ++rpc, method: "tools/call", params: { name: "get_portfolio_overview", arguments: {} } }) });
  check("A17. After the PDF, Stop sharing with Claude leads; once stopped, the share is gone and its token is refused", after401.status === 401 && (await page.getByTestId("use-in-claude-stop").count()) === 0 && /Nothing shared from this browser/.test(await page.getByTestId("claude-connection-state").innerText()), { status: after401.status });
  check("A18. The visitor's own workspace was never created; everything stayed in the sample", (await ls(page, "atlas-proposal-engine")) === null);
  await ctx.close();
}

async function journeyB(browser) {
  const { ctx, page } = await newVisitor(browser);
  await page.goto(`${ORIGIN}/`);
  await page.getByTestId("try-sample").click();
  await waitStep(page, "claude");
  // An answer changed after the review: it's withheld from the share until reviewed again, so Claude must ask.
  await page.goto(`${ORIGIN}/client-objectives#dq-lossAbility`);
  const group = (q) => page.locator(`[role="group"][aria-labelledby="dq-${q}"]`);
  await group("lossAbility").getByRole("button", { name: "Low", exact: true }).click();
  await page.waitForTimeout(300);
  // Earlier links keep working: the old setup address opens Stratovell AI.
  await page.goto(`${ORIGIN}/use-in-claude`);
  await page.waitForURL(/\/copilot$/);
  await waitStep(page, "claude");
  check("B1. The old Use in Claude address opens Stratovell AI", true);
  const token = await connect(page, async (p) => {
    const brief = await p.getByTestId("connector-preview-brief").innerText();
    check("B2. Consent shows the changed answer withheld until reviewed", /Not shared until reviewed: Ability to absorb losses/.test(brief), brief.slice(0, 200));
  });
  const o = JSON.parse((await call(token, "get_portfolio_overview")).texts[0]);
  await call(token, "get_scope_overview"); // both decision inputs reach the client before it decides
  const ask = await call(token, "propose_allocation", { outcome: "ask_question", headline: "A question before proposing a mix", rationale: "Test client (not Claude): one material answer is withheld until reviewed, so no mix is proposed yet.", question: { text: `Please discuss "Ability to absorb losses" with the client and record it.`, decides: "How much risk the mix can carry." } });
  const link = linkIn(ask.texts);
  check("B3. Claude can't assume the withheld answer, so it asks; the reply carries this share's review link", (o.client.client_brief.withheld_until_reviewed ?? []).includes("Ability to absorb losses") && JSON.parse(ask.texts[0]).outcome === "ask_question" && !!link);
  await page.goto(link);
  await waitStep(page, "answer");
  await shot(page, "b01-question.png");
  await page.getByTestId("proposal-primary").click();
  await page.waitForURL(/\/client-objectives#dq-lossAbility/);
  await page.getByTestId("record-review").click();
  await page.waitForTimeout(300);
  const cont = page.getByTestId("continue-to-share");
  check("B4. Answered and reviewed in Client objectives; the continue link goes back to Stratovell AI to share the update", (await cont.getAttribute("href")) === `/copilot?share=${new URL(link).searchParams.get("share")}&update=1`);
  await cont.click();
  await page.waitForURL((u) => u.pathname === "/copilot" && u.searchParams.get("update") === "1");
  await page.getByTestId("share-update-send").waitFor();
  const brief = await page.getByTestId("connector-preview-brief").innerText();
  check("B5. Fresh consent in place on Stratovell AI: the reviewed brief, nothing withheld", /The reviewed client brief: 10 reviewed answers\./.test(brief) && !/Not shared until reviewed/.test(brief), brief.slice(0, 120));
  await shot(page, "b02-share-update.png", true);
  await page.getByTestId("share-update-send").click();
  await page.waitForURL((u) => u.pathname === "/copilot" && u.search === new URL(link).search);
  await page.locator('[data-testid="share-status"][data-state="waiting"]').waitFor();
  check("B6. After sharing, the same proposal waits for Claude, with the prompt to continue", /I shared an updated engagement in Stratovell/.test(await page.getByTestId("share-status").innerText()));
  const o2 = JSON.parse((await call(token, "get_portfolio_overview")).texts[0]);
  const decided = await proposeCash(token);
  check("B7. With the same token, the test client reads the reviewed brief and proposes through the same share", o2.client.client_brief.reviewed_answers === 10 && !(o2.client.client_brief.withheld_until_reviewed ?? []).length && JSON.parse(decided.texts[0]).outcome === "propose_changes" && linkIn(decided.texts) === link);
  await page.reload();
  await waitStep(page, "review");
  check("B8. The advisor is back on that same proposal, with Claude's proposal to review", page.url() === link && (await page.getByTestId("allocation-group").count()) > 0);
  await shot(page, "b03-same-proposal.png", true);
  await page.getByTestId("use-in-claude-stop").first().click();
  await page.waitForTimeout(500);
  check("B9. Stop sharing, from the same page", (await page.getByTestId("use-in-claude-stop").count()) === 0);
  await ctx.close();
}

async function journeyC(browser) {
  const { ctx, page } = await newVisitor(browser);
  await page.goto(`${ORIGIN}/`);
  await page.getByTestId("try-sample").click();
  await waitStep(page, "claude");
  // Two separate consents for the same proposal; each share's test client returns a differently titled proposal.
  const TA = "Proposal A (first share)";
  const TB = "Proposal B (second share)";
  const tokenA = await connect(page, async () => {});
  await call(tokenA, "get_portfolio_overview"); // the brief reaches the client before it decides
  const linkA = linkIn((await proposeCash(tokenA, TA)).texts);
  const tokenB = await connect(page, async () => {});
  await call(tokenB, "get_portfolio_overview");
  const linkB = linkIn((await proposeCash(tokenB, TB)).texts);
  const idA = new URL(linkA).searchParams.get("share");
  const idB = new URL(linkB).searchParams.get("share");
  check("C1. Two separately consented shares of the same proposal, each with its own returned proposal", !!idA && !!idB && idA !== idB);

  const headline = () => page.getByTestId("allocation-headline").innerText();
  const shown = async (title) => {
    await page.locator('[data-testid="allocation-headline"]', { hasText: title }).waitFor();
    const groups = await page.getByTestId("allocation-group").allInnerTexts();
    return { headline: (await headline()).trim(), groups: groups.map((g) => g.split("\n")[0]) };
  };
  await page.goto(linkA);
  const a1 = await shown(TA);
  check("C2. A's review link shows A's proposal", a1.headline === TA && a1.groups.every((g) => g.includes(TA)), a1);
  await shot(page, "c01-share-a.png", true);

  // Same tab, no reload: a marker on window survives only in-app navigation.
  await page.evaluate(() => (window.__sameTab = "kept"));
  const reviewLink = (id) => page.locator(`[data-testid="use-in-claude-share"][data-share="${id}"] [data-testid="use-in-claude-review"]`);
  await reviewLink(idB).click();
  await page.waitForURL((u) => u.searchParams.get("share") === idB);
  const b1 = await shown(TB);
  const noA = (await page.locator('[data-testid="allocation-proposal"]', { hasText: TA }).count()) === 0;
  check("C3. B's Review link, in the same tab: the address and the proposal shown are B's, with nothing of A's left", b1.headline === TB && b1.groups.every((g) => g.includes(TB)) && noA && (await page.evaluate(() => window.__sameTab)) === "kept", b1);
  await shot(page, "c02-switched-to-b.png", true);

  await reviewLink(idA).click();
  await page.waitForURL((u) => u.searchParams.get("share") === idA);
  const a2 = await shown(TA);
  const noB = (await page.locator('[data-testid="allocation-proposal"]', { hasText: TB }).count()) === 0;
  check("C4. And back to A, in the same tab: A's proposal again, with nothing of B's left", a2.headline === TA && a2.groups.every((g) => g.includes(TA)) && noB && (await page.evaluate(() => window.__sameTab)) === "kept", a2);

  // The share-specific controls act on the opened share: Add on B adds B's action, not A's.
  await reviewLink(idB).click();
  await page.waitForURL((u) => u.searchParams.get("share") === idB);
  await shown(TB);
  await page.getByTestId("allocation-add").first().click();
  await waitStep(page, "approve");
  const recs = JSON.parse(await ls(page, "stratovell-sample-workspace")).state.recommendations.filter((r) => r.origin?.source === "test_client");
  const titles = [...new Set(recs.map((r) => r.title))];
  const json = JSON.stringify(recs);
  check("C5. Add on B, after switching from A in the same tab, adds B's action only", recs.length > 0 && json.includes(TB) && !json.includes(TA) && (await page.evaluate(() => window.__sameTab)) === "kept", { titles });
  await shot(page, "c03-added-b.png", true);

  // Stop sharing stays visible for each active share; stopping both leaves nothing shared.
  check("C6. Stop sharing is visible for both active shares", (await page.getByTestId("use-in-claude-stop").count()) === 2);
  for (let i = 0; i < 2; i++) {
    await page.getByTestId("use-in-claude-stop").first().click();
    await page.waitForTimeout(500);
  }
  check("C7. Stopping both from the same page leaves nothing shared", (await page.getByTestId("use-in-claude-stop").count()) === 0);
  await ctx.close();
}

// ---------------------------------------------------------------------------------------------------------------------
// Codex's re-review of d2945da: the share being viewed, and Stop sharing.

/** Whether a share's token still reads the engagement (a revoked share's token is refused with 401). */
async function tokenWorks(token) {
  const r = await call(token, "get_portfolio_overview");
  return r.status === 200 && r.isError === false;
}
const briefOf = async (token) => JSON.parse((await call(token, "get_portfolio_overview")).texts[0]).client.client_brief;
/** A share: consent in this browser, then the test client reads the brief and returns a proposal titled `title`. */
async function shareWithDraft(page, title) {
  const token = await connect(page, async () => {});
  await call(token, "get_portfolio_overview");
  const link = linkIn((await proposeCash(token, title)).texts);
  return { token, link, id: new URL(link).searchParams.get("share") };
}
const row = (page, id) => page.locator(`[data-testid="use-in-claude-share"][data-share="${id}"]`);
const viewingRows = async (page) => page.locator('[data-testid="use-in-claude-share"][data-viewing="true"]').evaluateAll((els) => els.map((e) => e.getAttribute("data-share")));
const headlineIs = (page, title) => page.locator('[data-testid="allocation-headline"]', { hasText: title }).waitFor();
const addEnabled = async (page) => (await page.getByTestId("allocation-add").count()) === 1 && (await page.getByTestId("allocation-add").isEnabled());
const shownTitles = (page) => page.getByTestId("allocation-headline").allInnerTexts();
const status = (page) => page.getByTestId("share-status").getAttribute("data-state").catch(() => null);
async function sampleVisitor(browser) {
  const v = await newVisitor(browser);
  await v.page.goto(`${ORIGIN}/`);
  await v.page.getByTestId("try-sample").click();
  await waitStep(v.page, "claude");
  return v;
}

async function journeyD(browser) {
  const { ctx, page } = await sampleVisitor(browser);
  const A = await shareWithDraft(page, "Proposal A (issued)");
  await page.goto(A.link);
  await headlineIs(page, "Proposal A (issued)");
  await page.getByTestId("allocation-add").first().click();
  await waitStep(page, "approve");
  await page.getByTestId("proposal-primary").click();
  await page.waitForURL(/\/recommendations/);
  const approve = page.getByRole("button", { name: "Approve", exact: true });
  await approve.first().waitFor();
  while ((await approve.count()) > 0) {
    await approve.first().click();
    await page.waitForTimeout(200);
  }
  await page.goto(`${ORIGIN}/accounts-assets?review=1`);
  await page.waitForTimeout(800);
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
  await page.locator("#version-note").fill("Fictional approval of the proposal returned through share A.");
  await approveVersion.click();
  const dl = page.waitForEvent("download");
  await page.getByRole("button", { name: "Issue final PDF" }).first().click();
  await dl;
  // A newer share B for the same proposal, then A's review link again.
  const B = await shareWithDraft(page, "Proposal B (newer share)");
  await page.goto(A.link);
  await waitStep(page, "stop_sharing");
  check("D1. After the PDF, a newer share B exists; reopening A's link marks A's row Currently viewing and leads to Stop sharing", JSON.stringify(await viewingRows(page)) === JSON.stringify([A.id]) && (await row(page, A.id).getByTestId("use-in-claude-viewing").innerText()).trim() === "Currently viewing", await viewingRows(page));
  await shot(page, "d01-viewing-a-issued.png", true);
  await page.getByTestId("proposal-primary").click();
  await page.locator('[data-testid="share-status"][data-state="stopped"]').waitFor();
  await page.waitForTimeout(500);
  const aOk = await tokenWorks(A.token);
  const bOk = await tokenWorks(B.token);
  check("D2. The main Stop sharing button stops A, the share being viewed: A's token is refused, B's still works, B stays listed, and the address still names A", !aOk && bOk && (await row(page, A.id).count()) === 0 && (await row(page, B.id).count()) === 1 && new URL(page.url()).searchParams.get("share") === A.id, { aOk, bOk });
  await shot(page, "d02-stopped-a.png", true);
  await row(page, B.id).getByTestId("use-in-claude-review").click();
  await page.waitForURL((u) => u.searchParams.get("share") === B.id);
  await headlineIs(page, "Proposal B (newer share)");
  check("D3. B is still usable: its Review link opens its proposal, now marked Currently viewing", JSON.stringify(await viewingRows(page)) === JSON.stringify([B.id]) && (await shownTitles(page)).length === 1);
  await ctx.close();
}

async function journeyE(browser) {
  const { ctx, page } = await sampleVisitor(browser);
  const A = await shareWithDraft(page, "Proposal A (to stop)");
  const B = await shareWithDraft(page, "Proposal B (kept)");
  await page.goto(A.link);
  await headlineIs(page, "Proposal A (to stop)");
  check("E1. Viewing A: only A's row is marked Currently viewing, and A's draft can be added", JSON.stringify(await viewingRows(page)) === JSON.stringify([A.id]) && (await addEnabled(page)), await viewingRows(page));
  await shot(page, "e01-viewing-a.png", true);
  // Stop in A's own row; nothing else happens on the page (no navigation, no focus change).
  await page.evaluate(() => (window.__sameTab = "kept"));
  await row(page, A.id).getByTestId("use-in-claude-stop").click();
  await page.locator('[data-testid="share-status"][data-state="stopped"]').waitFor({ timeout: 5000 });
  const titles = await shownTitles(page);
  check("E2. Stopping A from its row clears A's draft and selections at once and says it was stopped; the address still names A, with no reload", titles.length === 0 && (await page.getByTestId("allocation-add").count()) === 0 && (await page.getByTestId("allocation-group").count()) === 0 && new URL(page.url()).searchParams.get("share") === A.id && (await page.evaluate(() => window.__sameTab)) === "kept", { titles });
  await page.waitForTimeout(500);
  await shot(page, "e02-stopped-a.png", true);
  // A focus check later doesn't bring A's draft back.
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await page.waitForTimeout(1000);
  check("E3. A later focus check keeps A stopped and its draft cleared", (await status(page)) === "stopped" && (await shownTitles(page)).length === 0);
  const aOk = await tokenWorks(A.token);
  const bOk = await tokenWorks(B.token);
  check("E4. A's token is refused; B's still works and B stays listed with its Review link and Stop sharing", !aOk && bOk && (await row(page, A.id).count()) === 0 && (await row(page, B.id).getByTestId("use-in-claude-review").count()) === 1 && (await row(page, B.id).getByTestId("use-in-claude-stop").isVisible()), { aOk, bOk });
  await row(page, B.id).getByTestId("use-in-claude-review").click();
  await page.waitForURL((u) => u.searchParams.get("share") === B.id);
  await headlineIs(page, "Proposal B (kept)");
  const bAdd = await addEnabled(page);
  await page.getByTestId("allocation-add").first().click();
  await waitStep(page, "approve");
  const recs = JSON.parse(await ls(page, "stratovell-sample-workspace")).state.recommendations.filter((r) => r.origin?.source === "test_client");
  check("E5. B is usable after A was stopped: its proposal opens and Add adds B's action", bAdd && JSON.stringify(recs).includes("Proposal B (kept)") && !JSON.stringify(recs).includes("Proposal A (to stop)"));
  await ctx.close();
}

async function journeyF(browser) {
  const { ctx, page } = await sampleVisitor(browser);
  const A = await shareWithDraft(page, "Proposal A (viewed)");
  const B = await shareWithDraft(page, "Proposal B (newer)");
  // The engagement changes after both shares (an answer is changed and reviewed again).
  await page.goto(`${ORIGIN}/client-objectives#dq-lossAbility`);
  const group = page.locator('[role="group"][aria-labelledby="dq-lossAbility"]');
  await group.getByRole("button", { name: "Low", exact: true }).click();
  await page.waitForTimeout(300);
  await page.getByTestId("record-review").first().click();
  await page.waitForTimeout(300);
  await page.goto(A.link);
  await waitStep(page, "update_share");
  const before = { a: JSON.stringify(await briefOf(A.token)), b: JSON.stringify(await briefOf(B.token)) };
  await page.getByTestId("proposal-primary").click();
  await page.getByTestId("share-update-send").click();
  await page.waitForURL((u) => u.pathname === "/copilot" && u.searchParams.get("share") === A.id && !u.searchParams.get("update"));
  await page.locator('[data-testid="share-status"][data-state="waiting"]').waitFor();
  const after = { a: JSON.stringify(await briefOf(A.token)), b: JSON.stringify(await briefOf(B.token)) };
  check("F1. Viewing A, the main Share the update sends the update to A, not to the newer B", before.a === before.b && after.a !== before.a && after.b === before.b && new URL(page.url()).searchParams.get("share") === A.id);
  // A's client proposes again from the updated engagement.
  await call(A.token, "get_scope_overview");
  await proposeCash(A.token, "Proposal A (after the update)");
  await page.reload();
  await headlineIs(page, "Proposal A (after the update)");
  check("F2. A's new draft is shown, A's row is marked Currently viewing, and it can be added", JSON.stringify(await viewingRows(page)) === JSON.stringify([A.id]) && (await addEnabled(page)));
  await page.evaluate(() => (window.__sameTab = "kept"));
  await row(page, B.id).getByTestId("use-in-claude-stop").click();
  await row(page, B.id).waitFor({ state: "detached" });
  await page.waitForTimeout(500);
  const aOk = await tokenWorks(A.token);
  const bOk = await tokenWorks(B.token);
  check("F3. Stopping B while viewing A keeps A's draft: still shown and addable, A still marked; B's token is refused, A's works", (await shownTitles(page)).join() === "Proposal A (after the update)" && (await addEnabled(page)) && (await status(page)) !== "stopped" && JSON.stringify(await viewingRows(page)) === JSON.stringify([A.id]) && !bOk && aOk && (await page.evaluate(() => window.__sameTab)) === "kept", { aOk, bOk });
  await shot(page, "f01-stopped-b-viewing-a.png", true);
  await page.getByTestId("allocation-add").first().click();
  await waitStep(page, "approve");
  const added = JSON.parse(await ls(page, "stratovell-sample-workspace")).state;
  const addedIds = added.recommendations.filter((r) => r.origin?.source === "test_client").map((r) => r.id);
  await row(page, A.id).getByTestId("use-in-claude-stop").click();
  await page.locator('[data-testid="share-status"][data-state="stopped"]').waitFor({ timeout: 5000 });
  const kept = JSON.parse(await ls(page, "stratovell-sample-workspace")).state;
  const stillThere = addedIds.every((id) => kept.recommendations.some((r) => r.id === id && !r.approvedByAdvisor) && kept.workingDraft.memberIds.includes(id));
  check("F4. After Add, stopping A clears its draft from the page and keeps the added actions in the working draft, still to approve", addedIds.length > 0 && stillThere && (await shownTitles(page)).length === 0 && (await step(page)) === "approve" && !(await tokenWorks(A.token)), { added: addedIds.length });
  await shot(page, "f02-stopped-a-kept-added.png", true);
  await ctx.close();
}

let browser;
(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  browser = await chromium.launch();
  // ONLY=<letter> runs one journey (used to check that the new journeys fail on the code before the fix).
  const only = process.env.ONLY;
  if (!only || only === "A") await journeyA(browser);
  if (!only || only === "B") await journeyB(browser);
  if (!only || only === "C") await journeyC(browser);
  if (!only || only === "D") await journeyD(browser);
  if (!only || only === "E") await journeyE(browser);
  if (!only || only === "F") await journeyF(browser);
  const file = path.join(OUT, "results.json");
  const all = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")).filter((r) => r.device !== DEVICE) : [];
  fs.writeFileSync(file, JSON.stringify([...all, ...results], null, 1));
  const failed = results.filter((r) => !r.pass).length;
  console.log(`\n[${DEVICE}] ${results.length - failed} of ${results.length} checks passed`);
  await browser.close();
  process.exit(failed ? 1 : 0);
})().catch(async (e) => {
  console.error(e);
  await browser?.close();
  process.exit(2);
});
