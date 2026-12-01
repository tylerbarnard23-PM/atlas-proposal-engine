// #123 part 2 cloud evidence: Use in Claude, from the advisor's browser and from the connector's side. The built app on
// an isolated *.localhost origin with PGlite; fictional data only. Claude itself isn't reachable from the container, so
// a scripted MCP client stands in for it: it registers a loopback return address (accepted only on a local check) and
// is labelled a test client everywhere. Claude's own callback is used only to show its consent page and a denial.
// Usage: node evidence-run.cjs <outDir>  (outDir holds workspace.json: a returning browser's fictional engagement)
const { chromium, devices } = require("playwright");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const OUT = process.argv[2];
const ORIGIN = "http://connector.localhost:3976";
const RAW = "http://127.0.0.1:3976";
const CLAUDE_CB = "https://claude.ai/api/mcp/auth_callback";
const LOOPBACK_CB = "http://127.0.0.1:47999/callback";
const OWN = fs.readFileSync(path.join(OUT, "workspace.json"), "utf8");
const OWN_STATE = JSON.parse(OWN).state;
const PRIVATE_NOTE = OWN_STATE.client.advisorDiscoveryNotes;
const NEVER = [PRIVATE_NOTE, OWN_STATE.client.fullName, ...OWN_STATE.accounts.map((a) => a.name), OWN_STATE.advisor.name, OWN_STATE.advisor.email].filter(Boolean);
const results = [];
const transcript = [];
const check = (name, pass, detail = "") => {
  results.push({ name, pass: !!pass, detail: typeof detail === "string" ? detail : JSON.stringify(detail) });
  console.log(`${pass ? "PASS" : "FAIL"}  ${name}${detail ? `: ${typeof detail === "string" ? detail : JSON.stringify(detail)}` : ""}`);
};
const inFirstScreen = async (page, testId) => {
  const box = await page.getByTestId(testId).first().boundingBox();
  const vp = page.viewportSize();
  return !!box && box.y >= 0 && box.y + box.height <= vp.height;
};
const pkce = () => {
  const verifier = crypto.randomBytes(32).toString("base64url");
  return { verifier, challenge: crypto.createHash("sha256").update(verifier).digest("base64url") };
};
const api = async (p, init = {}) => {
  const r = await fetch(RAW + p, init);
  const text = await r.text();
  let body = null;
  try {
    body = JSON.parse(text);
  } catch {}
  return { status: r.status, headers: r.headers, body, text };
};
async function register(redirect, name) {
  const r = await api("/api/oauth/register", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ client_name: name, redirect_uris: [redirect] }) });
  if (r.status !== 201) throw new Error(`register ${r.status} ${r.text}`);
  return r.body.client_id;
}
const authorizeUrl = (clientId, challenge, redirect) =>
  `${ORIGIN}/oauth/authorize?${new URLSearchParams({ response_type: "code", client_id: clientId, redirect_uri: redirect, state: "fictional-state-123", code_challenge: challenge, code_challenge_method: "S256", resource: `${ORIGIN}/api/mcp`, scope: "stratovell.allocation" })}`;
let rpc = 0;
async function mcp(token, method, params = {}) {
  const r = await api("/api/mcp", { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify({ jsonrpc: "2.0", id: ++rpc, method, params }) });
  transcript.push({ method, params: method === "tools/call" ? params : undefined, status: r.status, result: r.body?.result ? { isError: r.body.result.isError, content: r.body.result.content?.map((c) => c.text.slice(0, 1500)), tools: r.body.result.tools?.map((t) => t.name) } : r.body });
  return r;
}
const call = (t, name, args = {}) => mcp(t, "tools/call", { name, arguments: args });
const texts = (r) => (r.body?.result?.content ?? []).map((c) => c.text);

// The scripted stand-in for Claude's judgment: the test provider's fixed rules for a cautious brief with a planned
// withdrawal (raise the withdrawal in cash from equities, then cap equities at 60%). Fixed rules, not analysis.
function scriptedDecision(brief, scope) {
  const answer = (q) => brief.answers?.find((a) => a.question === q)?.answer ?? "";
  const total = scope.totals.current;
  const amount = (c) => scope.allocation.find((a) => a.asset_class === c)?.current ?? 0;
  const m = answer("Liquidity needs").match(/^Planned withdrawal: ([A-Z]{3}) ([\d,]+(?:\.\d+)?), within 1 year/);
  const need = m ? Number(m[2].replace(/,/g, "")) : 0;
  const raise = Math.max(0, need - amount("cash"));
  const shift = Math.max(0, amount("equity") - raise - 0.6 * total);
  const pct = (n) => Math.round((n / total) * 1000) / 10;
  const pos = scope.positions.filter((p) => !p.proposed_only && (p.current ?? 0) > 0);
  const equity = pos.filter((p) => p.asset_class === "equity").sort((a, b) => b.current - a.current)[0];
  const bonds = pos.filter((p) => p.asset_class === "fixed_income" && p.account === equity.account).sort((a, b) => b.current - a.current)[0];
  return {
    outcome: "propose_changes",
    headline: `Raise cash to ${pct(amount("cash") + raise)}% and lower equities to ${pct(amount("equity") - raise - shift)}%`,
    rationale: "Scripted test client (not Claude): the withdrawal due within a year is moved to cash, and equities are capped for the stated moderate risk tolerance.",
    client_basis: [
      { question: "liquidity", supports: "The planned withdrawal falls within a year." },
      { question: "lossWillingness", supports: "A moderate willingness to accept losses fits less equity than held today." },
    ],
    proposed_weights: [
      { asset_class: "equity", pct: pct(amount("equity") - raise - shift) },
      { asset_class: "fixed_income", pct: pct(amount("fixed_income") + shift) },
      { asset_class: "cash", pct: pct(amount("cash") + raise) },
    ],
    alternative: { summary: "Raise cash only: less selling, more equity exposure than the stated risk tolerance suggests." },
    groups: [
      ...(raise > 0 ? [{ title: "Raise cash from the existing equity fund", rationale: "Proceeds stay as cash for the withdrawal.", legs: [{ holding_id: equity.holding_id, change: "reduce", amount: raise }] }] : []),
      ...(shift > 0 ? [{ title: "Shift from equities into the existing bond fund", rationale: "One funded group: the sale pays for the purchase.", legs: [{ holding_id: equity.holding_id, change: "reduce", amount: shift }, { holding_id: bonds.holding_id, change: "increase", amount: shift }] }] : []),
    ],
  };
}

/** Share from the browser through a loopback test client; returns its tokens. */
async function shareViaLoopback(page, label) {
  const clientId = await register(LOOPBACK_CB, "Fictional MCP test client");
  const { verifier, challenge } = pkce();
  let landed = null;
  await page.route("http://127.0.0.1:47999/**", (route) => {
    landed = route.request().url();
    return route.fulfill({ status: 200, contentType: "text/html", body: "<p>Test client callback (stand-in)</p>" });
  });
  await page.goto(authorizeUrl(clientId, challenge, LOOPBACK_CB));
  await page.getByTestId("connector-share").waitFor();
  if (label) await page.screenshot({ path: path.join(OUT, label) });
  await page.getByTestId("connector-share").click();
  await page.waitForURL((u) => u.host === "127.0.0.1:47999");
  await page.unroute("http://127.0.0.1:47999/**");
  const code = new URL(landed).searchParams.get("code");
  const t = await api("/api/oauth/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "authorization_code", code, code_verifier: verifier, client_id: clientId, redirect_uri: LOOPBACK_CB }).toString() });
  return { clientId, landed, token: t };
}

let browser;
(async () => {
  browser = await chromium.launch();
  const desktop = { viewport: { width: 1360, height: 900 }, deviceScaleFactor: 2 };
  const phone = devices["iPhone 13"];
  const newCtx = async (opts, seed) => {
    const ctx = await browser.newContext(opts);
    if (seed) await ctx.addInitScript((ws) => { if (!sessionStorage.getItem("seeded") && !localStorage.getItem("atlas-proposal-engine")) localStorage.setItem("atlas-proposal-engine", ws); sessionStorage.setItem("seeded", "1"); }, seed);
    const page = await ctx.newPage();
    page.setDefaultTimeout(30_000);
    page.on("dialog", (d) => d.accept());
    return { ctx, page };
  };

  // 1. Availability and discovery: status, OAuth metadata, the landing card and the Use in Claude page, fresh browser.
  const status = await api("/api/connector");
  check("Use in Claude is available on this server, with its MCP address", status.body?.available === true && status.body.mcpUrl === `${ORIGIN}/api/mcp`, status.body);
  const meta = await api("/.well-known/oauth-authorization-server");
  check("OAuth metadata: PKCE S256 only, public clients, dynamic registration", JSON.stringify(meta.body?.code_challenge_methods_supported) === '["S256"]' && JSON.stringify(meta.body?.token_endpoint_auth_methods_supported) === '["none"]' && meta.body?.registration_endpoint === `${ORIGIN}/api/oauth/register`);
  const prm = await api("/.well-known/oauth-protected-resource");
  check("Protected-resource metadata names the MCP endpoint and this authorization server", prm.body?.resource === `${ORIGIN}/api/mcp` && prm.body?.authorization_servers?.[0] === ORIGIN);
  const noToken = await mcp(null, "tools/list");
  check("The MCP endpoint without a token: 401 with WWW-Authenticate naming the resource metadata", noToken.status === 401 && /resource_metadata="http:\/\/connector\.localhost:3976\/\.well-known\/oauth-protected-resource"/.test(noToken.headers.get("www-authenticate") ?? ""));
  const evil = await api("/api/oauth/register", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ client_name: "x", redirect_uris: ["https://evil.example/callback"] }) });
  check("Registration refuses a return address that is neither Claude's nor a local loopback", evil.status === 400, evil.body);

  {
    const { ctx, page } = await newCtx(desktop);
    await page.goto(`${ORIGIN}/`);
    await page.waitForFunction(() => /^Available$/.test(document.querySelector('[data-testid="connector-status"]')?.textContent?.trim() ?? ""));
    check("Landing: the Use in Claude card says Available and links to the set-up page", /^Available$/i.test((await page.getByTestId("connector-status").textContent()).trim()) && (await page.getByTestId("use-in-claude").getAttribute("href")) === "/use-in-claude");
    await page.getByTestId("connector-status").scrollIntoViewIfNeeded();
    await page.screenshot({ path: path.join(OUT, "b1-landing-connector.png") });
    await page.getByTestId("use-in-claude").click();
    await page.getByTestId("use-in-claude-steps").waitFor();
    check("Use in Claude page: the MCP address to paste, and what is and isn't shared", (await page.getByTestId("use-in-claude-url").innerText()) === `${ORIGIN}/api/mcp` && /Never shared:.*private discovery notes/.test(await page.getByTestId("use-in-claude-data").innerText()));
    check("Use in Claude page, fresh browser: nothing is shared", (await page.getByTestId("use-in-claude-shares").innerText()).includes("Nothing is shared from this browser"));
    await page.screenshot({ path: path.join(OUT, "b2-use-in-claude.png"), fullPage: true });

    // 2. /copilot for a visitor with no API-key setup: Continue in Claude leads; the API-key path stays one click away.
    await page.goto(`${ORIGIN}/copilot`);
    await page.getByTestId("proposal-primary").waitFor();
    await page.waitForFunction(() => document.querySelector('[data-testid="proposal-primary"]')?.textContent?.includes("Continue in Claude"));
    check("/copilot, fresh: Continue in Claude is the primary action, in the first screen", (await page.getByTestId("proposal-primary").innerText()).includes("Continue in Claude") && (await inFirstScreen(page, "proposal-primary")));
    check("/copilot, fresh: the note says no GitHub account and no API key", /no GitHub account and no API key/.test(await page.getByTestId("proposal-step-note").innerText()));
    check("/copilot, fresh: Connect with an API key is still offered", await page.getByTestId("proposal-secondary-connect").isVisible());
    await page.screenshot({ path: path.join(OUT, "b3-copilot-fresh.png") });
    await ctx.close();
  }
  {
    const { ctx, page } = await newCtx(phone);
    await page.goto(`${ORIGIN}/copilot`);
    await page.waitForFunction(() => document.querySelector('[data-testid="proposal-primary"]')?.textContent?.includes("Continue in Claude"));
    check("/copilot, fresh, phone: Continue in Claude in the first screen", await inFirstScreen(page, "proposal-primary"));
    await page.screenshot({ path: path.join(OUT, "b3-copilot-fresh-phone.png") });
    await ctx.close();
  }

  // 3. A returning advisor's browser (a fictional engagement with a private note). Claude's consent page, then a denial.
  const { ctx, page } = await newCtx(desktop, OWN);
  const holdingsBefore = JSON.stringify(OWN_STATE.holdings);
  {
    const clientId = await register(CLAUDE_CB, "Claude");
    const { challenge } = pkce();
    let landed = null;
    await page.route("https://claude.ai/**", (route) => {
      landed = route.request().url();
      return route.fulfill({ status: 200, contentType: "text/html", body: "<p>Claude callback (intercepted in this test)</p>" });
    });
    await page.goto(authorizeUrl(clientId, challenge, CLAUDE_CB));
    await page.getByTestId("connector-share").waitFor();
    const who = await page.getByTestId("connector-consent-client").innerText();
    check("Consent, Claude's request: names Claude and claude.ai", /Claude \(claude\.ai\) asks to work on one engagement from this browser/.test(who), who);
    check("Consent: warns to continue only after choosing Connect in your own Claude account", /Continue only if you just chose Connect/.test(await page.getByTestId("connector-own-request").innerText()));
    const engagement = await page.getByTestId("connector-engagement").innerText();
    check("Consent: shows the engagement held in this browser, and offers the fictional sample instead", engagement.includes(OWN_STATE.client.fullName) && (await page.getByTestId("connector-use-sample").isVisible()));
    check("Consent: lists what is never shared", /private discovery notes.*original statements.*client's and household's names/.test(await page.getByTestId("connector-never").innerText()));
    await page.locator("summary", { hasText: "Show the exact data" }).click();
    const exact = await page.getByTestId("connector-exact").innerText();
    const leaked = NEVER.filter((s) => exact.includes(s));
    check("Consent, exact data: no private note, client name, account name or advisor details; accounts as Account N", leaked.length === 0 && exact.includes('"name": "Account 1"'), leaked);
    await page.screenshot({ path: path.join(OUT, "b4-consent-claude.png"), fullPage: true });
    check("Opening the consent page creates no owner key in the browser", (await page.evaluate(() => localStorage.getItem("stratovell-connector-owner"))) === null);
    await page.getByTestId("connector-deny").click();
    await page.waitForURL((u) => u.host === "claude.ai");
    const back = new URL(landed);
    check("Don't share: back to Claude's callback with access_denied and the state, no code", back.searchParams.get("error") === "access_denied" && back.searchParams.get("state") === "fictional-state-123" && !back.searchParams.has("code"));
    await page.unroute("https://claude.ai/**");
  }

  // 4. Share through the loopback test client (the stand-in for Claude), then its tool calls.
  const one = await shareViaLoopback(page, "b5-consent-test-client.png");
  check("Share: back to the client with a code and the state", !!new URL(one.landed).searchParams.get("code") && new URL(one.landed).searchParams.get("state") === "fictional-state-123");
  check("The code is exchanged with the PKCE verifier for a Bearer token pair", one.token.status === 200 && one.token.body?.token_type === "Bearer" && !!one.token.body?.refresh_token, { status: one.token.status, expires_in: one.token.body?.expires_in });
  const T = one.token.body.access_token;
  const init = await mcp(T, "initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "evidence", version: "0" } });
  check("MCP initialize: Stratovell, with the allocation task's instructions", init.body?.result?.serverInfo?.name === "stratovell" && /propose_allocation/.test(init.body?.result?.instructions ?? ""));
  const list = await mcp(T, "tools/list");
  check("MCP tools/list: the web path's allocation tools", JSON.stringify(list.body?.result?.tools?.map((t) => t.name)) === JSON.stringify(["get_portfolio_overview", "list_insights", "get_holding", "simulate_recommendation", "check_proposal_readiness", "get_scope_overview", "simulate_scope_change", "propose_allocation"]), list.body?.result?.tools?.map((t) => t.name));
  const early = await call(T, "propose_allocation", { outcome: "maintain_current_mix", headline: "x", rationale: "x", client_basis: [] });
  check("A decision before reading the brief and scope is refused", early.body?.result?.isError === true, texts(early)[0]?.slice(0, 160));
  const overview = await call(T, "get_portfolio_overview");
  const scope = await call(T, "get_scope_overview");
  const brief = JSON.parse(texts(overview)[0]).client.client_brief;
  const proposed = await call(T, "propose_allocation", scriptedDecision(brief, JSON.parse(texts(scope)[0])));
  check("propose_allocation: accepted, and the result points the advisor back to Stratovell for review", proposed.body?.result?.isError === false && /Saved for the advisor's review in Stratovell/.test(texts(proposed).join("\n")), texts(proposed)[1]);
  const seen = [overview, scope, proposed].flatMap(texts).join("\n");
  const seenLeaks = NEVER.filter((s) => seen.includes(s));
  check("Nothing the client received names the client, the accounts or the advisor, or carries the private note", seenLeaks.length === 0 && seen.includes("Account 1"), seenLeaks);
  const again = await call(T, "propose_allocation", scriptedDecision(brief, JSON.parse(texts(scope)[0])));
  check("Only one decision per share", again.body?.result?.isError === true);

  // 5. Back in the advisor's browser: the share, the returned draft, explicit Add.
  await page.goto(`${ORIGIN}/use-in-claude`);
  await page.getByTestId("use-in-claude-share").first().waitFor();
  const shareRow = await page.getByTestId("use-in-claude-share").first().innerText();
  check("Use in Claude lists the share as a test client's, with its draft returned", /Fictional MCP test client \(test client\)/.test(shareRow) && /Draft returned/.test(shareRow) && /this engagement/.test(shareRow), shareRow.replace(/\n/g, " · "));
  await page.screenshot({ path: path.join(OUT, "b6-use-in-claude-share.png"), fullPage: true });
  await page.getByTestId("use-in-claude-review").first().click();
  await page.waitForURL(/\/copilot/);
  await page.getByTestId("allocation-proposal").waitFor();
  const primary = await page.getByTestId("proposal-primary").innerText();
  check("Stratovell AI: Review proposal is the primary action once the draft is back", primary.includes("Review proposal"), primary);
  const origin = await page.getByTestId("copilot-answer-origin").innerText().catch(() => "");
  const badges = (await page.getByTestId("copilot-draft-origin").allTextContents()).concat(await page.locator('[data-testid="allocation-proposal"]').innerText());
  check("The returned draft is labelled a test example, never Claude's", /Test provider example/i.test(origin) && !/Claude draft|Prepared by Claude/i.test(badges.join(" ")), origin);
  check("The Review step's note doesn't claim the draft is Claude's", /^The proposal draft is back/.test(await page.getByTestId("proposal-step-note").innerText()));
  check("The decision shows the proposed groups for review", (await page.getByTestId("allocation-group").count()) > 0 && /propose|Raise cash/i.test(await page.getByTestId("allocation-proposal").innerText()));
  const recsBefore = await page.evaluate(() => JSON.parse(localStorage.getItem("atlas-proposal-engine")).state.recommendations.length);
  check("Nothing was added to the engagement before the advisor chose to", recsBefore === 0);
  await page.getByTestId("allocation-proposal").scrollIntoViewIfNeeded();
  await page.screenshot({ path: path.join(OUT, "b7-copilot-review.png"), fullPage: true });
  await page.getByTestId("allocation-add").first().click();
  await page.waitForFunction(() => JSON.parse(localStorage.getItem("atlas-proposal-engine")).state.recommendations.length > 0);
  const ws = await page.evaluate(() => JSON.parse(localStorage.getItem("atlas-proposal-engine")).state);
  check("Add: the drafts join the working draft unapproved and out of the PDF, labelled as the test provider's", ws.recommendations.length > 0 && ws.recommendations.every((r) => !r.approvedByAdvisor && !r.includeInPdf && r.origin?.kind === "example" && r.origin.source === "test_provider"), ws.recommendations.map((r) => [r.type, r.actionAmount, r.origin?.kind]));
  check("Observed holdings are unchanged", JSON.stringify(ws.holdings) === holdingsBefore);
  await page.screenshot({ path: path.join(OUT, "b8-copilot-added.png") });
  await page.goto(`${ORIGIN}/recommendations`);
  await page.getByTestId("rec-origin").first().waitFor();
  check("Recommendations shows them as test examples awaiting approval", /Test provider example/i.test(await page.getByTestId("rec-origin").first().textContent()));
  await page.screenshot({ path: path.join(OUT, "b9-recommendations.png") });

  // 6. Another browser can't see, read or stop the share; requests from another site are refused.
  const grantId = (await page.evaluate(async () => {
    const r = await fetch("/api/connector", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "list", owner_key: localStorage.getItem("stratovell-connector-owner") }) });
    return r.json();
  })).shares[0].id;
  {
    const other = await newCtx(desktop);
    await other.page.goto(`${ORIGIN}/use-in-claude`);
    await other.page.getByTestId("use-in-claude-shares").waitFor();
    await other.page.waitForFunction(() => !document.querySelector('[data-testid="use-in-claude-shares"]')?.textContent?.includes("Loading"));
    check("Another browser lists nothing", (await other.page.getByTestId("use-in-claude-shares").innerText()).includes("Nothing is shared from this browser"));
    const probe = await other.page.evaluate(async (id) => {
      const key = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
      const post = (body) => fetch("/api/connector", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...body, owner_key: key }) }).then(async (r) => ({ status: r.status, body: await r.json() }));
      return { draft: await post({ action: "draft", grant_id: id }), revoke: await post({ action: "revoke", grant_id: id }) };
    }, grantId);
    check("Another browser can't read the draft (404) or stop the share", probe.draft.status === 404 && probe.revoke.body.stopped === false, probe);
    await other.ctx.close();
  }
  const cross = await api("/api/connector", { method: "POST", headers: { "content-type": "application/json", origin: "https://evil.example" }, body: JSON.stringify({ action: "list", owner_key: "a".repeat(43) }) });
  check("The owner endpoint refuses another site (403)", cross.status === 403);

  // 7. An oversale through a second share: the engines keep it from being added.
  const two = await shareViaLoopback(page);
  const T2 = two.token.body.access_token;
  await call(T2, "get_portfolio_overview");
  const scope2 = JSON.parse(texts(await call(T2, "get_scope_overview"))[0]);
  const eq = scope2.positions.find((p) => p.asset_class === "equity");
  const fi = scope2.positions.find((p) => p.asset_class === "fixed_income");
  const over = await call(T2, "propose_allocation", {
    outcome: "propose_changes",
    headline: "Sell more equity than is held",
    rationale: "Fictional oversale, to check the engines refuse it.",
    client_basis: [{ question: "liquidity", supports: "Fictional." }],
    proposed_weights: scope2.allocation.map((a) => ({ asset_class: a.asset_class, pct: a.asset_class === "equity" ? 0 : a.asset_class === "fixed_income" ? Math.round(((a.current + eq.current) / scope2.totals.current) * 1000) / 10 : Math.round((a.current / scope2.totals.current) * 1000) / 10 })),
    alternative: { summary: "Keep today's mix." },
    groups: [{ title: "Oversell", rationale: "Fictional.", legs: [{ holding_id: eq.holding_id, change: "reduce", amount: eq.current + 50_000 }, { holding_id: fi.holding_id, change: "increase", amount: eq.current + 50_000 }] }],
  });
  const overGroups = JSON.parse(texts(over)[0]).groups;
  check("An oversale is not feasible: the engines refuse to sell more than the position holds", overGroups.length === 1 && overGroups[0].feasible === false, overGroups[0]?.not_feasible_reason);

  // 8. Stop sharing ends both shares; their tokens stop working.
  await page.goto(`${ORIGIN}/use-in-claude`);
  await page.getByTestId("use-in-claude-stop").first().waitFor();
  const rowsBefore = await page.getByTestId("use-in-claude-share").count();
  for (let i = 0; i < rowsBefore; i++) {
    await page.getByTestId("use-in-claude-stop").first().click();
    await page.waitForFunction((n) => document.querySelectorAll('[data-testid="use-in-claude-share"]').length === n, rowsBefore - i - 1);
  }
  check("Stop sharing removes the shares from this browser", (await page.getByTestId("use-in-claude-shares").innerText()).includes("Nothing is shared from this browser"), `${rowsBefore} stopped`);
  const after1 = await mcp(T, "tools/list");
  const after2 = await mcp(T2, "tools/list");
  check("After Stop sharing, both tokens are refused (401)", after1.status === 401 && after2.status === 401);
  const refresh = await api("/api/oauth/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: one.token.body.refresh_token }).toString() });
  check("After Stop sharing, the refresh token is refused", refresh.status === 400);
  await ctx.close();

  // 9. The phone consent page.
  {
    const { ctx: pctx, page: p } = await newCtx(phone, OWN);
    const clientId = await register(CLAUDE_CB, "Claude");
    await p.goto(authorizeUrl(clientId, pkce().challenge, CLAUDE_CB));
    await p.getByTestId("connector-share").waitFor();
    await p.screenshot({ path: path.join(OUT, "b10-consent-phone.png"), fullPage: true });
    check("Consent, phone: Share and Don't share both available", (await p.getByTestId("connector-share").isVisible()) && (await p.getByTestId("connector-deny").isVisible()));
    await pctx.close();
  }

  // Tokens are random and already revoked; still, keep them out of the saved transcript.
  const redacted = JSON.stringify(transcript, null, 1).split(T).join("<access token>").split(T2).join("<access token 2>");
  fs.writeFileSync(path.join(OUT, "mcp-transcript.json"), redacted);
  fs.writeFileSync(path.join(OUT, "results.json"), JSON.stringify(results, null, 1));
  const failed = results.filter((r) => !r.pass).length;
  console.log(`\n${results.length - failed} of ${results.length} checks passed`);
  await browser.close();
  process.exit(failed ? 1 : 0);
})().catch(async (e) => {
  console.error(e);
  fs.writeFileSync(path.join(OUT, "results.json"), JSON.stringify(results, null, 1));
  await browser?.close();
  process.exit(2);
});
