// Stratovell plugin proof of concept: the scripted test client plays Claude's hosted connector flow against the real
// connector, following the plugin's skill step by step. Fictional Okafor household only; no model and no real Claude
// call. The server is the built app on an isolated *.localhost origin with its own PGlite database (see README.md).
// usage: node poc.cjs <outDir>     env: ORIGIN (default http://plugin.localhost:3981)
const { chromium } = require("playwright");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

const OUT = process.argv[2];
const O = process.env.ORIGIN ?? "http://plugin.localhost:3981";
const RAW = O.replace(/\/\/[^/:]+/, "//127.0.0.1");
const REPO = path.join(__dirname, "..", "..", "..");
const ZIP = path.join(REPO, "integrations", "claude-plugin", "upload", "stratovell-plugin-0.1.0.zip");
const STATEMENT = path.join(REPO, "docs", "evidence", "statement-first-onboarding-2026-12-08", "statements", "okafor-consolidated-2026-11-30.pdf");
const CLAUDE_CB = "https://claude.ai/api/mcp/auth_callback"; // Claude's hosted callback, intercepted in this browser
// Names as words and account numbers as written ("4417", "XXXX-4417"); masked hex ids such as h_8d4e754542914417 are not account numbers.
const PRIVATE = /\b(?:Okafor|Daniel|Priya)\b|(?<![0-9A-Za-z])(?:4417|8823|5530)(?![0-9A-Za-z])|XXXX-/; // the fictional household's names and account numbers
fs.mkdirSync(OUT, { recursive: true });

const results = [];
const check = (name, pass, detail = "") => {
  const d = typeof detail === "string" ? detail : JSON.stringify(detail);
  results.push({ name, pass: !!pass, detail: d.slice(0, 600) });
  console.log(`${pass ? "PASS" : "FAIL"}  ${name}${d ? `: ${d.slice(0, 300)}` : ""}`);
};
const api = async (p, init = {}) => {
  const r = await fetch(RAW + p, init);
  const text = await r.text();
  let body = null;
  try {
    body = JSON.parse(text);
  } catch {}
  return { status: r.status, body, text, headers: r.headers };
};
let rpcId = 0;
const sent = []; // every text the test client received
const rpc = async (token, method, params) => {
  const r = await api("/api/mcp", { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, body: JSON.stringify({ jsonrpc: "2.0", id: ++rpcId, method, params }) });
  sent.push(r.text);
  return r;
};
const call = async (token, name, args = {}) => {
  const r = await rpc(token, "tools/call", { name, arguments: args });
  return { status: r.status, isError: !!r.body?.result?.isError, texts: (r.body?.result?.content ?? []).map((c) => c.text), error: r.body?.error };
};
const revisionIn = (texts) => Number((texts.join("\n").match(/share revision: (\d+)/) ?? [])[1]);
const squash = (t) => String(t ?? "").replace(/\s+/g, " ").trim();

(async () => {
  // 1. The package: the zip's connector points at a Stratovell /api/mcp, and the skill names only the connector's tools.
  const mcpJson = JSON.parse(execFileSync("unzip", ["-p", ZIP, ".mcp.json"]).toString());
  const skill = execFileSync("unzip", ["-p", ZIP, "skills/stratovell-proposal/SKILL.md"]).toString();
  const pluginUrl = new URL(mcpJson.mcpServers.stratovell.url);
  check("1a. the uploaded zip holds one remote http connector at https://<site>/api/mcp, with no keys", mcpJson.mcpServers.stratovell.type === "http" && pluginUrl.protocol === "https:" && pluginUrl.pathname === "/api/mcp" && Object.keys(mcpJson.mcpServers.stratovell).length === 2, mcpJson);
  const namedTools = [...new Set([...skill.matchAll(/`((?:get|list|check|simulate|resolve|draft)_[a-z_]+|propose_allocation)`/g)].map((m) => m[1]))].sort();

  // 2. Discovery as Claude does it: an unauthenticated call, then the metadata it points to.
  const anon = await api("/api/mcp", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
  const challenge = anon.headers.get("www-authenticate") ?? "";
  check("2a. an unauthenticated MCP call gets 401 with resource_metadata", anon.status === 401 && /resource_metadata="[^"]+\/\.well-known\/oauth-protected-resource"/.test(challenge), challenge);
  const prm = (await api("/.well-known/oauth-protected-resource/api/mcp")).body;
  check("2b. protected-resource metadata: resource is the exact /api/mcp URL the plugin uses on its site", prm?.resource === `${O}/api/mcp` && new URL(prm.resource).pathname === pluginUrl.pathname, prm);
  const asm = (await api("/.well-known/oauth-authorization-server")).body;
  check("2c. authorization-server metadata: S256 PKCE only, public clients, dynamic registration", JSON.stringify(asm?.code_challenge_methods_supported) === '["S256"]' && JSON.stringify(asm?.token_endpoint_auth_methods_supported) === '["none"]' && asm?.registration_endpoint === `${O}/api/oauth/register`, asm);

  // 3. Registration: Claude's hosted callback is accepted; anything else is refused.
  const register = (uris) => api("/api/oauth/register", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ client_name: "Fictional MCP test client (stands in for Claude)", redirect_uris: uris }) });
  const reg = await register([CLAUDE_CB]);
  check("3a. registering with Claude's hosted callback is accepted (no client secret)", reg.status === 201 && !!reg.body?.client_id && !reg.body?.client_secret && reg.body?.token_endpoint_auth_method === "none", { status: reg.status, method: reg.body?.token_endpoint_auth_method });
  const evil = await register(["https://callback.example/cb"]);
  check("3b. registering any other callback is refused", evil.status >= 400, { status: evil.status, body: evil.body });
  const mixed = await register([CLAUDE_CB, "https://callback.example/cb"]);
  check("3c. a list that adds another callback to Claude's is refused", mixed.status >= 400, { status: mixed.status });

  // 4. The advisor's side, in the browser: the fictional Okafor household from its statement, discovery reviewed.
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  page.setDefaultTimeout(30_000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e.message).slice(0, 200)));
  page.on("dialog", (d) => d.accept());
  await page.goto(`${O}/clients`, { waitUntil: "networkidle" });
  await page.getByTestId("clients-upload").first().click();
  await page.waitForURL(/onboarding/);
  await page.getByTestId("household-name").fill("Okafor Household (fictional)");
  await page.getByTestId("client-name").fill("Daniel & Priya Okafor (fictional)");
  await page.getByTestId("statement-file").setInputFiles(STATEMENT);
  await page.getByTestId("commit-statement").waitFor({ timeout: 20_000 });
  if (await page.getByTestId("confirm-statement-values").count()) await page.getByTestId("confirm-statement-values").click();
  await page.getByTestId("commit-statement").click();
  await page.getByTestId("statement-added").waitFor();
  await page.getByTestId("continue-to-goals").click();
  await page.waitForURL(/onboarding\/goals/);
  await page.waitForTimeout(800);
  await page.getByTestId("mode-guided").click();
  await page.waitForTimeout(800);
  const G = page.getByTestId("discovery-guided");
  const btn = (t, n = 0) => G.getByRole("button", { name: t, exact: true }).nth(n).click();
  const ANSWER = {
    objectives: () => btn("Preserve wealth"),
    timeHorizon: () => G.getByLabel("YEARS").fill("12"),
    income: () => btn("No income needed"),
    liquidity: () => btn("No planned withdrawals"),
    lossWillingness: async () => { await btn("Moderate"); await G.getByLabel(/RATIONALE/i).fill("Accepts a moderate fall; stated in the meeting (fictional)."); },
    lossAbility: async () => { await btn("Moderate"); await G.getByLabel(/RATIONALE/i).fill("Ample assets, no near-term income need (fictional)."); },
    behaviour: async () => { await btn("Wait and do nothing"); await btn("A balance of steadiness and growth"); await btn("10 to 20%"); await btn("Held"); },
    riskAssessment: async () => { await btn("Moderate"); await G.getByLabel(/RATIONALE/i).fill("Moderate willingness and ability; held through a past fall (fictional)."); },
    taxSensitivity: () => btn("Moderate"),
    concentrations: async () => { const n = await G.getByRole("button", { name: "Reduce gradually", exact: true }).count(); for (let i = 0; i < n; i++) await btn("Reduce gradually", i); },
    securitiesToRetain: () => btn("None"),
    restrictedInvestments: () => btn("None"),
  };
  const answered = new Set();
  for (let i = 0; i < 60 && (await G.getAttribute("data-done")) !== "true"; i++) {
    const q = new URL(page.url()).searchParams.get("q");
    if (!answered.has(q) && ANSWER[q]) { await ANSWER[q](); answered.add(q); await page.waitForTimeout(250); }
    const mr = G.getByTestId(`mark-reviewed-${q}`);
    if ((await mr.count()) && (await mr.isEnabled())) await mr.click();
    await page.getByTestId("guided-save-next").click();
    await page.waitForTimeout(400);
  }
  const progress = squash(await page.getByTestId("discovery-progress").innerText()).slice(0, 80);
  check("4a. the advisor completed and reviewed discovery for the fictional household (in Stratovell, not Claude)", (await G.getAttribute("data-done")) === "true", progress);
  await page.goto(`${O}/engagement/portfolio/accounts?review=1`, { waitUntil: "networkidle" });
  const confirmAll = page.getByRole("button", { name: /Confirm all without flags/ });
  if (await confirmAll.count()) await confirmAll.click();
  await page.waitForTimeout(800);

  // 5. Connect, as Claude's hosted flow does: authorize with PKCE S256, consent in the advisor's browser, Claude's callback.
  const verifier = crypto.randomBytes(32).toString("base64url");
  const codeChallenge = crypto.createHash("sha256").update(verifier).digest("base64url");
  let landed = null;
  await ctx.route("https://claude.ai/**", (r) => {
    landed = r.request().url();
    return r.fulfill({ status: 200, contentType: "text/html", body: "<p>Claude's callback (intercepted in this test)</p>" });
  });
  const authorize = (extra = {}) => `${O}/oauth/authorize?${new URLSearchParams({ response_type: "code", client_id: reg.body.client_id, redirect_uri: CLAUDE_CB, state: "fictional-state", code_challenge: codeChallenge, code_challenge_method: "S256", resource: `${O}/api/mcp`, ...extra })}`;
  await page.goto(authorize({ code_challenge_method: "plain" }), { waitUntil: "networkidle" });
  check("5a. an authorization request without S256 PKCE gets no consent button", (await page.getByTestId("connector-share").count()) === 0, squash(await page.locator("body").innerText()).slice(0, 160));
  await page.goto(authorize(), { waitUntil: "networkidle" });
  await page.getByTestId("connector-share").waitFor();
  const exact = (await page.getByTestId("connector-exact").textContent()) ?? "";
  check("5b. the consent page is in Stratovell, in the advisor's browser; private is the default; the exact data has no names or account numbers", (await page.getByTestId("share-mode-private").isChecked()) && !PRIVATE.test(exact), exact.slice(0, 200));
  await page.screenshot({ path: path.join(OUT, "01-consent.png") });
  await page.getByTestId("connector-share").click();
  await page.waitForURL((u) => u.href.startsWith(CLAUDE_CB));
  const code = new URL(landed).searchParams.get("code");
  check("5c. consent returns to Claude's hosted callback with a code and the same state", !!code && new URL(landed).searchParams.get("state") === "fictional-state", landed?.replace(/code=[^&]+/, "code=<redacted>"));
  const tokenReq = (v) => api("/api/oauth/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "authorization_code", code, code_verifier: v, client_id: reg.body.client_id, redirect_uri: CLAUDE_CB, resource: `${O}/api/mcp` }).toString() });
  const tok = await tokenReq(verifier);
  const token = tok.body?.access_token;
  check("5d. the token exchange with the PKCE verifier gives an access and a refresh token", !!token && !!tok.body?.refresh_token, { status: tok.status, expires_in: tok.body?.expires_in });
  // The code is deleted as it is read, so a replay fails whatever the verifier (a wrong verifier is covered in tests/connector.test.ts:356).
  const replay = await tokenReq(verifier);
  check("5e. the code works once: a replay is refused", replay.status >= 400 && !replay.body?.access_token, { status: replay.status, error: replay.body?.error_description });

  // 6. What the plugin's connector offers Claude.
  const init = await rpc(token, "initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "fictional-test-client", version: "0" } });
  const instructions = init.body?.result?.instructions ?? "";
  check("6a. initialize: the server's own instructions ask for share_revision and say nothing is approved or issued from Claude", /share_revision/.test(instructions) && /Nothing is added, approved or issued from this conversation/.test(instructions), instructions.slice(0, 160));
  const list = (await rpc(token, "tools/list", {})).body?.result?.tools ?? [];
  const offered = list.map((t) => t.name).sort();
  check("6b. every tool the skill names is offered; draft_recommendation is not", namedTools.every((t) => offered.includes(t)) && !offered.includes("draft_recommendation"), { offered, namedTools });
  const pa = list.find((t) => t.name === "propose_allocation");
  check("6c. propose_allocation requires share_revision and is the only tool that writes; the rest are read-only", pa?.inputSchema?.required?.includes("share_revision") && list.filter((t) => t.annotations?.readOnlyHint === false).map((t) => t.name).join() === "propose_allocation", list.map((t) => `${t.name}:${t.annotations?.readOnlyHint}`));

  // 7. The skill's steps 1 and 2: read everything, then readiness.
  const overview = await call(token, "get_portfolio_overview");
  const scope = await call(token, "get_scope_overview");
  const evidence = await call(token, "get_client_evidence");
  const exposures = await call(token, "get_exposures");
  const readiness = await call(token, "check_proposal_readiness");
  const rev = revisionIn([...overview.texts, ...scope.texts]);
  check("7a. the four reads and readiness succeed, and the share's revision is reported", [overview, scope, evidence, exposures, readiness].every((r) => !r.isError && r.texts.length) && rev >= 1, { rev });
  const ev = evidence.texts.join("\n");
  check("7b. evidence carries citable refs (ref@hash) and the advisor's reviewed overall assessment; nothing is scored", /risk\.overall@[0-9a-f]{6,}/.test(ev) && /reviewed/.test(ev) && !/"score"/i.test(ev), (ev.match(/"risk"[\s\S]{0,240}/) ?? [ev.slice(0, 240)])[0]);
  const ex = exposures.texts.join("\n");
  check("7c. exposures come from Stratovell's engine with a basis; industry is SEC SIC, never GICS", /exposure\.[a-z_]+\./.test(ex) && /basis/.test(ex) && !/\bGICS\b/.test(ex.replace(/(never|not) GICS/gi, "")), ex.slice(0, 200));
  fs.writeFileSync(path.join(OUT, "mcp-reads.json"), JSON.stringify({ overview: overview.texts, scope: scope.texts, evidence: evidence.texts, exposures: exposures.texts, readiness: readiness.texts }, null, 2));

  // 8. Safeguards the skill relies on: the connector refuses what the skill forbids.
  const refs = [...new Set([...ev.matchAll(/"ref":\s*"((?:client|risk)\.[a-zA-Z_]+)"/g)].map((m) => m[1]))];
  const cite = ["risk.overall", "client.objectives", "client.timeHorizon"].filter((r) => refs.includes(r));
  const decision = { outcome: "maintain_current_mix", headline: "Keep today's mix", rationale: "Scripted test client (not Claude): it follows the skill's steps with a fixed rule and holds today's mix for this proof of concept.", client_basis: cite.map((ref) => ({ ref, supports: "Reviewed by the advisor; the hold rests on it." })), uncertainties: ["Tax lots are not on the statement (fictional run)."], alternative: { summary: "Reduce the concentrated positions now rather than gradually." } };
  const noRev = await call(token, "propose_allocation", decision);
  check("8a. a decision without share_revision is refused", noRev.isError || !!noRev.error, (noRev.texts[0] ?? JSON.stringify(noRev.error)).slice(0, 200));
  const stale = await call(token, "propose_allocation", { ...decision, share_revision: rev + 1 });
  check("8b. a decision at a revision the advisor never shared is refused", stale.isError, (stale.texts[0] ?? "").slice(0, 200));
  const badRef = await call(token, "propose_allocation", { ...decision, share_revision: rev, client_basis: [{ ref: "client.notAQuestion", supports: "A fact the advisor never recorded or shared." }] });
  check("8c. citing a fact that isn't in the evidence is refused", badRef.isError && !/Too small/.test(badRef.texts[0] ?? ""), (badRef.texts[0] ?? "").slice(0, 200));

  // 9. The skill's steps 3 and 4: one decision, returned once at the revision read.
  const ok = await call(token, "propose_allocation", { ...decision, share_revision: rev });
  check("9a. the decision at the shared revision is accepted and Stratovell returns its own figures", !ok.isError && ok.texts.length > 0, ok.texts.join(" ").slice(0, 300));
  const again = await call(token, "propose_allocation", { ...decision, share_revision: rev });
  check("9b. an identical retry returns the first decision instead of a second draft", !again.isError && again.texts.join() === ok.texts.join(), again.texts.join(" ").slice(0, 160));
  fs.writeFileSync(path.join(OUT, "mcp-decision.json"), JSON.stringify({ rejected: { noRev, stale, badRef }, accepted: ok.texts, retry: again.texts }, null, 2));

  // 10. Back in Stratovell: the draft waits for the advisor; nothing is approved or issued.
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await page.goto(`${O}/engagement/proposal`, { waitUntil: "networkidle" });
  await page.getByTestId("allocation-proposal").waitFor({ timeout: 20_000 });
  const status = squash(await page.getByTestId("proposal-status").innerText());
  check("10a. Stratovell shows the returned draft for the advisor's review", /draft ready for review/i.test(status), status);
  await page.getByTestId("allocation-proposal").scrollIntoViewIfNeeded();
  await page.screenshot({ path: path.join(OUT, "02-draft-for-review.png") });
  await page.goto(`${O}/engagement/deliver`, { waitUntil: "networkidle" });
  const deliver = squash(await page.locator("main").innerText());
  check("10b. nothing is approved or issued: Deliver has no version", (await page.getByTestId("version-1").count()) === 0, deliver.slice(0, 160));

  // 11. Privacy over everything the client received, then Stop sharing ends access.
  const leaks = sent.filter((t) => PRIVATE.test(t));
  check("11a. nothing the test client received carries the household's names or account numbers", leaks.length === 0, leaks.map((t) => t.match(PRIVATE)?.[0]));
  fs.writeFileSync(path.join(OUT, "mcp-texts.json"), JSON.stringify(sent, null, 2));
  await page.goto(`${O}/engagement/deliver`, { waitUntil: "networkidle" });
  await page.getByTestId("deliver-stop-sharing").click();
  await page.getByTestId("stop-sharing-dialog").waitFor();
  await page.getByTestId("stop-sharing-confirm").click();
  await page.getByTestId("deliver-stopped").waitFor();
  const after = await call(token, "get_portfolio_overview");
  check("11b. after Stop sharing in Stratovell, the token no longer works", after.status === 401, { status: after.status });
  await page.screenshot({ path: path.join(OUT, "03-sharing-stopped.png") });
  check("11c. no page errors", errors.length === 0, errors);

  await browser.close();
  fs.writeFileSync(path.join(OUT, "results.json"), JSON.stringify({ origin: O, results }, null, 2));
  const failed = results.filter((r) => !r.pass).length;
  console.log(`\n${results.length - failed} of ${results.length} passed`);
  process.exit(failed ? 1 : 0);
})().catch((e) => {
  console.error(e);
  fs.writeFileSync(path.join(OUT, "results.json"), JSON.stringify({ origin: O, results, crash: String(e.stack) }, null, 2));
  process.exit(1);
});
