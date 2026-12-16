// Launch walk (LAUNCH_CONFIGURATION.md): the Okafor journey in the launch configuration, then every advisor-facing
// screen on desktop and mobile. Rehearsal-like server: connector on, STRATOVELL_SECURITY_DATA unset (identifier-only
// OpenFIGI for candidates, SEC never asked, holdings lookup off), COPILOT_MODE unset. One live, keyless OpenFIGI request
// for a real ETF ticker (identifier only). The labelled MCP test client stands in for Claude: no model, no real Claude
// call. Fictional household, advisor and firm only.
// Usage: node launch.cjs <outDir> <desktop|mobile>
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");
const { chromium, devices } = require("playwright");
const L = require("../proposal-stage-2026-12-13/lib.cjs");

const [OUT, DEVICE = "desktop"] = process.argv.slice(2);
const P = DEVICE === "mobile" ? "m" : "d";
const { note, check, shot, save } = L.recorder(OUT, DEVICE, P);
const O = L.O;
const STATEMENTS = path.join(__dirname, "..", "statement-first-onboarding-2026-12-08", "statements");
const OKAFOR = path.join(__dirname, "..", "okafor-acceptance-2026-12-15");
const QUARTZLINE = path.join(OKAFOR, "statements", "okafor-individual-quartzline-2026-11-30.pdf");
const squash = (t) => String(t ?? "").replace(/\s+/g, " ").trim();
// What a share may never carry (EVIDENCE_BASED_PROPOSALS.md section 5): the client's names and account numbers.
const PRIVATE = /Okafor|Daniel|Priya|4417|8823|5530|XXXX-/;
// Wording an advisor shouldn't meet at launch: data-provider names, setup text, test infrastructure.
const JARGON = /\bSEC\b|EDGAR|GICS|OpenFIGI|N-PORT|in this environment|provider|placeholder|not configured|STRATOVELL_|environment variable|API key|fake|test client|coming soon/;
const JARGON_DOC = /\bSEC\b|EDGAR|GICS|N-PORT|OpenFIGI/;
// The regulator disclaimer ("not affiliated with ... the SEC, FINRA") and the FINRA/SEC adviser-lookup address are
// required disclosures, not setup wording, so they are removed before the checks.
const legal = (t) => t.replace(/not affiliated with, reviewed, or endorsed by the SEC, FINRA/gi, "not affiliated with any regulator").replace(/adviserinfo\.sec\.gov/gi, "adviserinfo");

let page;
(async () => {
  const browser = await chromium.launch();
  ({ page } = await L.newPage(browser, devices, DEVICE, note));
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e).split("\n")[0]));
  const nextLabel = () => page.getByTestId("next-label").innerText();
  const pill = () => page.getByTestId("readiness-pill").innerText();
  const status = () => page.getByTestId("proposal-status").innerText();
  const q = (id) => page.locator(`section[data-question="${id}"]`);
  const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  const pdfText = async (download, name) => {
    const file = path.join(OUT, `${P}-${name}.pdf`);
    await download.saveAs(file);
    const txt = execFileSync("pdftotext", ["-layout", file, "-"]).toString().replace(/\s+/g, " ");
    return { txt, file };
  };
  const sent = []; // every text the test client received, checked for private data at the end
  const call = async (token, name, args = {}) => {
    const r = await L.call(token, name, args);
    sent.push(...r.texts);
    return r;
  };

  // Every advisor-facing screen: its text is kept and checked for technical or setup wording.
  const ROUTES = ["/", "/clients", "/engagement/client/goals", "/engagement/client/profile", "/engagement/portfolio/accounts", "/engagement/portfolio/statements", "/engagement/portfolio/workbench", "/engagement/portfolio/exposure", "/engagement/proposal", "/engagement/proposal/allocation", "/engagement/deliver", "/engagement/deliver/review", "/engagement/deliver/documents", "/engagement/deliver/contents", "/firm-branding", "/assumptions-disclosures", "/market-data", "/settings"];
  const pages = {};
  const sweep = async (phase) => {
    for (const r of ROUTES) {
      await page.goto(`${O}${r}`, { waitUntil: "networkidle" });
      await page.waitForTimeout(700);
      const text = squash(await page.locator("body").innerText());
      const hits = [...legal(text).matchAll(new RegExp(".{0,70}(" + JARGON.source + ").{0,70}", "gi"))].map((m) => m[0]);
      pages[`${phase} ${r}`] = { url: page.url(), hits, overflow: await overflow(), text };
      if (hits.length) note(`jargon ${phase} ${r}`, hits.slice(0, 4));
      await page.screenshot({ path: path.join(OUT, `${P}-sweep-${phase}-${r.replace(/\//g, "_") || "_"}.png`), fullPage: true });
    }
  };
  await sweep("first-visit");

  // 1. Create the client and import the statements: the consolidated brokerage and IRA statement, then the individual account.
  await page.goto(`${O}/clients`, { waitUntil: "networkidle" });
  await page.getByTestId("clients-upload").first().click();
  await page.waitForURL((u) => u.pathname === "/onboarding");
  await page.getByTestId("household-name").fill("Okafor Household");
  await page.getByTestId("client-name").fill("Daniel & Priya Okafor (fictional)");
  await page.getByTestId("statement-file").setInputFiles(path.join(STATEMENTS, "okafor-consolidated-2026-11-30.pdf"));
  await page.getByTestId("statement-review").waitFor();
  await shot(page, "01-consolidated-review");
  await page.getByTestId("commit-statement").click();
  await page.getByTestId("statement-added").waitFor();
  await page.getByTestId("add-another-statement").click();
  await page.getByTestId("statement-file").setInputFiles(QUARTZLINE);
  await page.getByTestId("statement-review").waitFor();
  await page.getByTestId("commit-statement").click();
  await page.getByTestId("statement-added").waitFor();
  const added = squash(await page.getByTestId("statement-added").innerText());
  await shot(page, "02-statements-added");
  check("1. client created and three accounts imported from two fictional statements", /Priya Okafor Individual/.test(added) || /3 accounts|three accounts/i.test(added), added.slice(0, 240));
  await page.getByTestId("continue-to-goals").click();
  await page.waitForURL(/\/onboarding\/goals/);

  // 2. Complete and review discovery: the ten core answers, the client's behaviour in a decline, an intent for each
  //    concentrated position, and the advisor's overall assessment with its rationale. Nothing is preselected.
  const choose = (id, name) => q(id).getByRole("button", { name, exact: true }).first().click();
  await q("objectives").getByRole("button", { name: "Grow wealth", exact: true }).first().click();
  await page.locator("#dq-timeHorizon-years").fill("15");
  await page.locator("#dq-timeHorizon-years").blur();
  await choose("liquidity", "No planned withdrawals");
  await choose("income", "No income needed");
  await choose("lossWillingness", "Moderate");
  await choose("lossAbility", "Moderate");
  await choose("taxSensitivity", "High");
  await choose("securitiesToRetain", "None");
  await choose("restrictedInvestments", "None");
  await choose("otherConstraints", "None");
  await page.getByTestId("record-review").click();
  await L.fillFullName(page);
  // The documents name the advisor and firm (fictional), on Firm & Branding.
  await page.goto(`${O}/firm-branding`, { waitUntil: "networkidle" });
  const field = (label) => page.locator(`xpath=//label[normalize-space()="${label}"]/following-sibling::input[1]`);
  await field("Firm name").fill("Larkspur Wealth Partners (fictional)");
  await field("Advisor name").fill("Morgan Ellery (fictional)");
  await field("Advisor name").blur();
  await page.goto(`${O}/engagement/client/goals`, { waitUntil: "networkidle" });
  await page.locator("#client-discovery").waitFor();
  check("2a. no risk level is preselected", (await q("riskAssessment").locator('[aria-pressed="true"]').allInnerTexts()).join() === "Not assessed yet");
  const b = q("behaviour");
  if (await b.getByRole("button", { name: "Record an answer instead" }).count()) await b.getByRole("button", { name: "Record an answer instead" }).click();
  await b.getByRole("button", { name: "Sell some", exact: true }).click();
  await b.getByRole("button", { name: "A balance of steadiness and growth", exact: true }).click();
  await b.getByRole("button", { name: "10 to 20%", exact: true }).click();
  await b.getByRole("button", { name: "Held", exact: true }).click();
  await b.getByLabel("When was that? (in the client’s words)").fill("2020, when markets fell (synthetic)");
  const conc = q("concentrations");
  const rows = conc.getByTestId("concentration-row");
  const n = await rows.count();
  const concText = squash(await rows.allInnerTexts().then((a) => a.join(" | ")));
  for (let i = 0; i < n; i++) await rows.nth(i).getByRole("button", { name: "Reduce gradually", exact: true }).click();
  // Willingness and capacity are the advisor's assessments: each needs its rationale before it is reviewed.
  await q("lossWillingness").getByLabel("Rationale (needed before review)").fill("Would accept a fall of 10 to 20% to pursue growth (synthetic).");
  await q("lossWillingness").getByLabel("Rationale (needed before review)").blur();
  await q("lossAbility").getByLabel("Rationale (needed before review)").fill("15-year horizon, no planned withdrawals, steady earned income (synthetic).");
  await q("lossAbility").getByLabel("Rationale (needed before review)").blur();
  await choose("riskAssessment", "Moderate");
  await q("riskAssessment").getByLabel("Rationale (required)").fill("Moderate overall: a 15-year horizon and moderate capacity, and the client would sell some in a fall (synthetic).");
  await page.getByTestId("record-review").click();
  await page.waitForTimeout(400);
  const progress = squash(await page.getByTestId("discovery-progress").innerText());
  const required = await page.locator('section[data-question][data-requirement="required"]').evaluateAll((els) => els.map((e) => `${e.getAttribute("data-question")}:${e.getAttribute("data-status")}`));
  note("required questions", required.join(" "));
  check("2. required discovery complete and reviewed; each concentrated position has an intent", /Required discovery complete/.test(progress) && n >= 3 && /AAPL|Apple/.test(concText), { progress, concentrated: n });
  await page.evaluate(() => window.scrollTo(0, 0));
  await shot(page, "03-discovery-complete");
  await q("riskAssessment").scrollIntoViewIfNeeded();
  await shot(page, "04-risk-assessment");

  // Portfolio review: the imported values are confirmed by the advisor.
  await page.goto(`${O}/engagement/portfolio/accounts?review=1`, { waitUntil: "networkidle" });
  await page.getByRole("button", { name: /Confirm all without flags/ }).click();
  await L.settle(page);

  // 3. Exposure in the launch configuration: no holdings lookup is made, no lookup status, setup text or empty chart.
  const lookups = [];
  page.on("request", (r) => r.url().endsWith("/api/security-data") && r.method() === "POST" && lookups.push(r.postData() ?? ""));
  await page.goto(`${O}/engagement/portfolio/exposure`, { waitUntil: "networkidle" });
  await page.waitForTimeout(1500);
  const expo = squash(await page.locator("main").innerText());
  const tabs = await page.getByRole("tab").allInnerTexts();
  note("exposure tabs", tabs.join(" | "));
  check("3. Exposure makes no holdings lookup and shows no lookup status", lookups.length === 0 && (await page.getByTestId("enrichment-status").count()) === 0, { lookups: lookups.length });
  check("3b. Exposure shows no SEC, EDGAR, GICS, OpenFIGI or N-PORT text", !/\bSEC\b|EDGAR|GICS|OpenFIGI|N-PORT/.test(expo), expo.match(/.{0,60}(\bSEC\b|EDGAR|GICS|OpenFIGI|N-PORT).{0,60}/)?.[0] ?? "");
  await shot(page, "05-exposure", { fullPage: DEVICE !== "mobile" });

  // Before sharing, the advisor chooses the cash that funds a replacement in the joint brokerage (Proposal › Allocation):
  // Stratovell never spends cash it wasn't told it may use.
  await page.goto(`${O}/engagement/proposal/allocation`, { waitUntil: "networkidle" });
  const fund = page.getByLabel("Eligible cash for Okafor Joint Brokerage (fictional)");
  await fund.selectOption({ label: "Cash & Money Market (USD)" });
  await fund.locator("xpath=ancestor::div[1]").getByRole("button", { name: /Set funding rule/ }).click();
  await L.settle(page);
  check("4c. the joint brokerage's eligible cash is chosen by the advisor", (await fund.inputValue()) !== "");

  // 5. Authorise the sharing mode: security-specific, naming the holdings, on the consent page.
  const reg = await L.api("/api/oauth/register", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ client_name: "Fictional MCP test client", redirect_uris: ["http://127.0.0.1:47998/callback"] }) });
  const crypto = require("crypto");
  const verifier = crypto.randomBytes(32).toString("base64url");
  const challenge = crypto.createHash("sha256").update(verifier).digest("base64url");
  let landed = null;
  await page.route("http://127.0.0.1:47998/**", (r) => {
    landed = r.request().url();
    return r.fulfill({ status: 200, contentType: "text/html", body: "<p>Test client callback</p>" });
  });
  await page.goto(`${O}/oauth/authorize?${new URLSearchParams({ response_type: "code", client_id: reg.body.client_id, redirect_uri: "http://127.0.0.1:47998/callback", state: "s", code_challenge: challenge, code_challenge_method: "S256", resource: `${O}/api/mcp` })}`);
  await page.getByTestId("connector-share").waitFor();
  check("5a. private (names stay here) is the default", await page.getByTestId("share-mode-private").isChecked());
  await page.getByTestId("share-mode-security_specific").check();
  await page.getByTestId("share-mode-holdings").waitFor();
  const boxes = page.getByTestId("share-mode-holdings").locator("input[type=checkbox]");
  for (let i = 0; i < (await boxes.count()); i++) await boxes.nth(i).check();
  const count = squash(await page.getByTestId("share-mode-count").innerText());
  const exact = (await page.getByTestId("connector-exact").textContent()) ?? "";
  check("5. security-specific chosen and recorded in the exact data; the preview names securities, not the client", exact.includes('"mode": "security_specific"') && /holdings named/.test(count) && !/Okafor|Daniel|Priya|4417|8823|5530/.test(exact), count);
  await page.getByTestId("share-mode").scrollIntoViewIfNeeded();
  await shot(page, "07-consent-security-specific");
  await page.getByTestId("connector-share").click();
  await page.waitForURL((u) => u.host === "127.0.0.1:47998");
  await page.unroute("http://127.0.0.1:47998/**");
  const tok = await L.api("/api/oauth/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "authorization_code", code: new URL(landed).searchParams.get("code"), code_verifier: verifier, client_id: reg.body.client_id, redirect_uri: "http://127.0.0.1:47998/callback" }).toString() });
  const token = tok.body.access_token;

  // 6. Claude gets structured, versioned evidence: refs with hashes, the reviewed assessment, exposures by ref.
  const overview = await call(token, "get_portfolio_overview");
  const scope = await call(token, "get_scope_overview");
  const evidence = await call(token, "get_client_evidence");
  const exposures = await call(token, "get_exposures");
  const ev = evidence.texts.join("\n");
  const ex = exposures.texts.join("\n");
  check("6. evidence carries versioned refs (ref@hash) and the advisor's reviewed overall assessment; nothing is scored", /client\.[a-z_]+@[0-9a-f]{6,}/i.test(ev) && /risk\.overall@[0-9a-f]{6,}/.test(ev) && /moderate/i.test(ev) && !/"score"/i.test(ev), ev.match(/"risk"[\s\S]{0,400}/)?.[0] ?? ev.slice(0, 300));
  check("6b. exposures by ref with basis; what isn't recorded is not available, never zero", /exposure\./.test(ex) && /not_available/.test(ex), ex.slice(0, 300));
  fs.writeFileSync(path.join(OUT, `${P}-mcp-evidence.json`), JSON.stringify({ overview: overview.texts, scope: scope.texts, evidence: evidence.texts, exposures: exposures.texts }, null, 2));
  const rev = await L.revisionOf(token);

  // 7. A clarification question, answered on the Proposal screen and shared.
  const asked = await call(token, "propose_allocation", { share_revision: rev, outcome: "ask_question", headline: "A question before proposing a mix", rationale: "Scripted test client: a scripted question for this acceptance run.", question: { text: "Do the Okafors plan to take money out in the next year? If so, how much, in which currency and when?", decides: "How much cash the mix must hold, and when.", fields: ["liquidity"] } });
  note("question accepted", !asked.isError);
  await L.focusEvent(page);
  await page.goto(`${O}/engagement/proposal`, { waitUntil: "networkidle" });
  await page.locator('[data-testid="question-card"][data-state="open"]').waitFor();
  check("7a. the question is on the Proposal screen and is the next step", (await nextLabel()) === "Answer Claude's question" && /additional information required/i.test(await status()), { next: await nextLabel(), status: await status() });
  await shot(page, "08-question");
  const card = page.getByTestId("question-card");
  const liq = card.locator('section[data-question="liquidity"]');
  await liq.getByRole("button", { name: "Planned withdrawal", exact: true }).click();
  await page.locator("#qc-liquidity-amount").fill("15000");
  await page.locator("#qc-liquidity-amount").blur();
  await liq.getByRole("button", { name: "Within 1 year", exact: true }).click();
  await card.getByTestId("fix-withdrawal-currency").selectOption("USD");
  await card.getByTestId("question-consent").check();
  await card.getByTestId("question-share").click();
  await page.locator('[data-testid="question-card"][data-state="saved"]').waitFor();
  await page.waitForFunction(() => /awaiting claude/i.test(document.querySelector('[data-testid="proposal-status"]')?.textContent ?? ""), null, { timeout: 15_000 }).catch(() => {});
  check("7. answered and shared: Awaiting Claude", /awaiting claude/i.test(await status()), await status());

  // 8. A complete multi-account proposal including a new candidate (resolved from public identifiers).
  const rev2 = await L.revisionOf(token);
  await call(token, "get_portfolio_overview");
  const s2 = JSON.parse((await call(token, "get_scope_overview")).texts[0]);
  await call(token, "get_client_evidence");
  const t0 = Date.now();
  const resolved = await call(token, "resolve_security", { identifier: { type: "ticker", value: "VXUS" } });
  const ms = Date.now() - t0;
  const cand = JSON.parse(resolved.texts[0] ?? "{}");
  note("resolve_security VXUS", { ms, text: resolved.texts[0]?.slice(0, 400) });
  check("8a. a real ETF ticker resolves through live, keyless OpenFIGI by identifier only; no industry is invented; no price", cand.candidate_ref === "candidate.C1" && !cand.industry && !/price/i.test(JSON.stringify(cand.price ?? "")), resolved.texts[0]?.slice(0, 300));
  const positions = s2.positions.filter((p) => !p.proposed_only);
  const aapl = positions.find((p) => /Apple/.test(p.name));
  const brokerage = s2.scope_accounts.find((a) => a.name === aapl?.account);
  const agg = positions.find((p) => /Aggregate Bond/.test(p.name) && p.account !== aapl?.account);
  const ira = s2.scope_accounts.find((a) => a.name === agg?.account);
  const vti = positions.find((p) => /Total Stock Market/.test(p.name) && p.account === agg?.account);
  note("positions", { brokerage: brokerage?.account_id, ira: ira?.account_id, aapl: aapl?.holding_id, agg: agg?.holding_id, vti: vti?.holding_id });
  const total = s2.totals.current;
  const now = Object.fromEntries((s2.allocation ?? []).map((a) => [a.asset_class, a.current ?? 0]));
  const moves = { fixed_income: -20_000, equity: 20_000 };
  const weights = Object.keys(now).filter((c) => now[c] > 0.005).map((c) => ({ asset_class: c, pct: Math.round(((now[c] + (moves[c] ?? 0)) / total) * 1000) / 10 }));
  const drift = Math.round((100 - weights.reduce((x, w) => x + w.pct, 0)) * 10) / 10;
  weights[0].pct = Math.round((weights[0].pct + drift) * 10) / 10;
  const decision = await call(token, "propose_allocation", {
    share_revision: rev2,
    outcome: "propose_changes",
    headline: "Trim the largest single stock and lean the IRA toward equity",
    rationale: "Scripted test client: a scripted two-account decision for this acceptance run. It reduces the largest single-company position gradually, as the client asked, and moves a little of the IRA's bonds to the broad equity fund within the reviewed moderate assessment.",
    client_basis: [
      { ref: "client.concentrations", supports: "The client asked to reduce each concentrated position gradually." },
      { ref: "risk.overall", supports: "The advisor's reviewed overall assessment is Moderate." },
    ],
    uncertainties: ["Tax lots for the Apple position are not on the statement (synthetic run)."],
    proposed_weights: weights,
    alternative: { summary: "Keep today's mix and revisit the concentrated positions next quarter." },
    groups: [
      {
        title: "Trim Apple into a second single company",
        rationale: "Reduce the largest concentration in the joint brokerage, funded by its own sale.",
        legs: [
          { holding_id: aapl.holding_id, change: "reduce", amount: 50_000 },
          { candidate: { ref: "candidate.C1", asset_class: "equity" }, account_id: brokerage.account_id, change: "increase", amount: 50_000 },
        ],
        evidence: ["client.concentrations", "risk.overall"],
        objective: "client.objectives",
        trade_offs: "A second single company still concentrates risk, at a smaller size.",
      },
      {
        title: "Lean the IRA toward broad equity",
        rationale: "Move some of the IRA's bond fund to the broad US equity fund already held there.",
        legs: [
          { holding_id: agg.holding_id, change: "reduce", amount: 20_000 },
          { holding_id: vti.holding_id, change: "increase", amount: 20_000 },
        ],
        evidence: ["risk.overall"],
        objective: "client.objectives",
      },
    ],
  });
  check("8. the two-account decision with a new candidate is accepted, exploratory until the advisor reviews the candidate", !decision.isError && /still_needed/.test(decision.texts.join(" ")), decision.texts.join(" ").slice(0, 400));

  // 9. Review rationale, evidence and calculated changes; review the candidate; add and approve.
  await L.focusEvent(page);
  await page.goto(`${O}/engagement/proposal`, { waitUntil: "networkidle" });
  await page.getByTestId("allocation-proposal").waitFor();
  check("9a. returned: Draft ready for review", /draft ready for review/i.test(await status()), await status());
  const groups = page.getByTestId("allocation-group");
  check("9b. both groups read as working papers across two accounts", (await groups.count()) === 2 && (await page.getByTestId("group-paper").count()) === 2, await groups.count());
  const ev1 = groups.nth(0).getByTestId("group-evidence");
  fs.writeFileSync(path.join(OUT, `${P}-mcp-decision.json`), JSON.stringify(decision.texts, null, 2));
  if ((await ev1.count()) === 0) note("group 1 has no evidence", squash(await groups.nth(0).innerText()).slice(0, 600));
  await ev1.locator("summary").click({ timeout: 5000 });
  const evText = squash(await ev1.innerText());
  check("9c. Show evidence lists the cited facts with source and date; the risk assessment is the advisor's, never a calculation", /Concentrated positions \(you reviewed it on/.test(evText) && /Overall risk assessment \(you reviewed it on/.test(evText) && !/risk assessment \(calculated/.test(evText), evText.slice(0, 300));
  await groups.nth(0).scrollIntoViewIfNeeded();
  await shot(page, "09-working-paper-evidence");
  await page.getByTestId("allocation-add").click();
  await L.settle(page);
  await page.goto(`${O}/engagement/proposal?step=review`, { waitUntil: "networkidle" });
  const panel = page.getByTestId("candidate-review").first();
  await panel.waitFor();
  const before = await page.getByRole("button", { name: /^Approve$/ }).evaluateAll((els) => els.map((e) => e.disabled));
  check("9d. with the candidate unreviewed, nothing in the decision is approvable", before.length > 0 && before.every(Boolean), before);
  await panel.scrollIntoViewIfNeeded();
  await shot(page, "10-candidate-review");
  const day = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
  await panel.getByTestId("candidate-confirm").check();
  await panel.getByLabel("Price", { exact: true }).fill("27.80");
  await panel.getByLabel("Currency", { exact: true }).selectOption("USD");
  await panel.getByLabel("As of", { exact: true }).fill(day);
  await panel.getByLabel("Where the price comes from", { exact: true }).fill("Custodian quote (fictional)");
  const own = panel.getByRole("radio", { name: "My own classification" });
  if (await own.count()) await own.check();
  check("9d2. the candidate panel has no SEC or GICS text", !/\bSEC\b|EDGAR|GICS/.test(squash(await panel.innerText())), squash(await panel.innerText()).slice(0, 300));
  await panel.getByLabel("Asset class", { exact: true }).selectOption("equity");
  await panel.getByLabel("Security type", { exact: true }).selectOption("etf");
  await panel.getByTestId("candidate-review-record").click();
  await panel.getByTestId("candidate-reviewed").waitFor();
  check("9e. the candidate's review is recorded as the advisor's own classification", /your own|you entered|your classification|yours/i.test(squash(await panel.getByTestId("candidate-reviewed").innerText())), squash(await panel.getByTestId("candidate-reviewed").innerText()).slice(0, 200));
  // Bulk approval never includes test-client examples, so the advisor approves each of the five records here.
  check("9f. Approve all eligible leaves the test client's examples out", /Nothing eligible to approve/.test(squash(await page.locator("main").innerText())));
  for (let i = 0; i < 10; i++) {
    const next = page.getByRole("button", { name: "Approve", exact: true }).first();
    if (!(await next.count())) break;
    await next.click();
    await page.waitForTimeout(300);
  }
  await L.settle(page);
  check("9. approved by the advisor: Approved", /^approved$/i.test(await status()), await status());

  // 10. Approve the version and issue both documents; the version's exposure on Deliver matches the record.
  await page.getByTestId("continue-to-deliver").click();
  await page.waitForURL((u) => u.pathname.startsWith("/engagement/deliver"));
  await L.settle(page);
  await page.getByRole("button", { name: "Approve version 1" }).click();
  await L.settle(page);
  const fp1 = await page.getByTestId("version-1").locator(".font-mono").innerText();
  const vx = page.getByTestId("version-exposure-1");
  await vx.locator("summary").click();
  const vxText = squash(await vx.innerText());
  check("10a. Deliver shows version 1's exposure from its frozen inputs, without SEC, GICS or N-PORT text", /Asset class/.test(vxText) && !/\bSEC\b|EDGAR|GICS|N-PORT|OpenFIGI/.test(vxText), vxText.slice(0, 300));
  await vx.scrollIntoViewIfNeeded();
  await shot(page, "11-version-exposure");
  const [c1] = await Promise.all([page.waitForEvent("download", { timeout: 120_000 }), page.getByTestId("client-proposal-1").click()]);
  const client = await pdfText(c1, "client-v1");
  await L.settle(page);
  const [r1] = await Promise.all([page.waitForEvent("download", { timeout: 120_000 }), page.getByTestId("advisor-record-1").click()]);
  const record = await pdfText(r1, "record-v1");
  await L.settle(page);
  check("10b. client proposal issued: fingerprint, the strategy in plain language, the reviewed risk assessment, never Claude", client.txt.includes(fp1) && /The strategy/.test(client.txt) && /Moderate, documented by your advisor/.test(client.txt) && !/Claude/.test(client.txt) && /Version 1 issued/.test(await pill()), { pill: await pill() });
  check("10c. advisor record: Claude's reasoning labelled as Claude's, the exposure page", record.txt.includes(fp1) && /Claude's Reasoning and Evidence/.test(record.txt) && /Exposure/.test(record.txt), r1.suggestedFilename());
  fs.writeFileSync(path.join(OUT, `${P}-client-v1.txt`), client.txt);
  fs.writeFileSync(path.join(OUT, `${P}-record-v1.txt`), record.txt);
  check("10d. neither document mentions SEC, EDGAR, GICS, N-PORT or OpenFIGI", !JARGON_DOC.test(legal(client.txt)) && !JARGON_DOC.test(legal(record.txt)), legal(client.txt + " || " + record.txt).match(new RegExp(".{0,80}(" + JARGON_DOC.source + ").{0,80}"))?.[0] ?? "");
  await sweep("issued");
  await page.goto(`${O}/engagement/deliver`, { waitUntil: "networkidle" });
  await L.settle(page);
  await shot(page, "12-version-1-issued");

  // 11. Stop Claude's access.
  await page.getByTestId("deliver-stop-sharing").click();
  await page.getByTestId("stop-sharing-dialog").waitFor();
  await page.getByTestId("stop-sharing-confirm").click();
  await page.getByTestId("deliver-stopped").waitFor();
  const after = await L.call(token, "get_scope_overview");
  check("11. sharing stopped; the token no longer reads the engagement; the version is unchanged", (after.status !== 200 || after.isError) && (await page.getByTestId("version-1").locator(".font-mono").innerText()) === fp1, { mcp: after.status, isError: after.isError });
  await shot(page, "13-sharing-stopped");

  // 12. Switch clients: a second fictional client starts empty and unshared; the Okafor client is as it was.
  await page.goto(`${O}/clients`, { waitUntil: "networkidle" });
  await page.getByTestId("clients-manual").click();
  await page.waitForURL(/\/engagement\/portfolio\/accounts\?e=eng_/);
  await L.settle(page);
  const other = squash(await page.locator("main").innerText());
  await page.goto(`${O}/engagement/proposal`, { waitUntil: "networkidle" });
  const otherProposal = squash(await page.locator("main").innerText());
  check("12a. the new client has none of the Okafor data, share, proposal or classification", !/Apple|Quartzline|Okafor|FERNHOLLOW/.test(other + otherProposal) && !/Shared with Claude|Awaiting Claude/.test(otherProposal), otherProposal.slice(0, 200));
  await page.goto(`${O}/engagement/portfolio/exposure`, { waitUntil: "networkidle" });
  check("12b. the new client's Exposure shows no Okafor data", !/Quartzline|Apple/.test(squash(await page.locator("main").innerText())));
  await sweep("empty-client");
  await page.goto(`${O}/clients`, { waitUntil: "networkidle" });
  const okafor = page.getByTestId("client-row").filter({ hasText: "Okafor" }).or(page.getByTestId("client-card").filter({ hasText: "Okafor" })).filter({ visible: true }).first();
  check("12c. the Okafor client is listed and no longer tagged as shared", (await okafor.count()) === 1 && (await okafor.getByTestId("client-shared").count()) === 0);
  await shot(page, "14-clients");
  await okafor.getByTestId("client-open").click();
  await page.waitForURL((u) => !u.pathname.startsWith("/clients"));
  await page.goto(`${O}/engagement/deliver`, { waitUntil: "networkidle" });
  await L.settle(page);
  check("12. back on the Okafor client: version 1 issued with the same fingerprint, sharing stopped", /Version 1 issued/.test(await pill()) && (await page.getByTestId("version-1").locator(".font-mono").innerText()) === fp1 && (await page.getByTestId("deliver-claude-access").count()) === 0, { pill: await pill() });
  await shot(page, "15-okafor-after-switch");

  // Across the run: nothing private reached the test client, the page fits the screen, and no page errors.
  const leaked = sent.filter((t) => PRIVATE.test(t)).map((t) => t.match(PRIVATE)[0]);
  check("privacy: the client's names and account numbers never reached the test client", leaked.length === 0, [...new Set(leaked)].join(", "));
  check("layout: no sideways scroll on the last screen; no page errors", (await overflow()) <= 0 && errors.length === 0, errors.slice(0, 3).join(" | "));

  fs.writeFileSync(path.join(OUT, `${P}-pages.json`), JSON.stringify(pages, null, 2));
  const overflowing = Object.entries(pages).filter(([, v]) => v.overflow > 0).map(([k]) => k);
  check("layout: no screen scrolls sideways", overflowing.length === 0, overflowing.join(", "));
  // Optional: keep this workspace (version 1 issued) so a later build can be checked against it (discovery guidance,
  // historical approvals unaffected).
  if (process.env.SAVE_STATE) fs.writeFileSync(process.env.SAVE_STATE, JSON.stringify({ fingerprint: fp1, state: await page.context().storageState() }));
  fs.writeFileSync(path.join(OUT, `${P}-mcp-texts.json`), JSON.stringify({ overview: overview.texts, scope: scope.texts, evidence: evidence.texts, exposures: exposures.texts, resolved: resolved.texts, decision: decision.texts }, null, 2));
  await browser.close();
  const failed = save();
  console.log(`RESULT ${failed === 0 ? "ALL PASS" : failed + " FAILED"}`);
  process.exit(failed === 0 ? 0 : 1);
})().catch(async (e) => {
  console.error(e);
  await page?.screenshot({ path: path.join(OUT, `${P}-99-failure.png`), fullPage: true }).catch(() => {});
  save();
  process.exit(2);
});
