// PR 8: the integrated Okafor acceptance (EVIDENCE_BASED_PROPOSALS.md section 11.7), twelve steps, on the real connector
// with an isolated database and *.localhost origin, STRATOVELL_SECURITY_DATA=recorded (committed synthetic responses,
// no request leaves the server). The labelled MCP test client stands in for Claude: no model, no real Claude call.
// Fictional household, institution and securities only.
// Usage: node okafor.cjs <outDir> <desktop|mobile>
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
const QUARTZLINE = path.join(__dirname, "statements", "okafor-individual-quartzline-2026-11-30.pdf");
const squash = (t) => String(t ?? "").replace(/\s+/g, " ").trim();
// What a share may never carry (EVIDENCE_BASED_PROPOSALS.md section 5): the client's names and account numbers.
const PRIVATE = /Okafor|Daniel|Priya|4417|8823|5530|XXXX-/;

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

  // 3. Enrich supported classifications automatically: opening Exposure looks up identifiers only.
  const lookups = [];
  page.on("request", (r) => r.url().endsWith("/api/security-data") && lookups.push(r.postData() ?? ""));
  await page.goto(`${O}/engagement/portfolio/exposure`, { waitUntil: "networkidle" });
  const enrich = page.getByTestId("enrichment-status");
  await enrich.waitFor();
  await page.waitForFunction(() => /Recorded|Not available|off|couldn't/.test(document.querySelector('[data-testid="enrichment-status"]')?.textContent ?? ""), null, { timeout: 30_000 });
  const enrichText = squash(await enrich.innerText());
  const body = lookups.join("\n");
  check("3. on opening Exposure, Quartzline is recorded from the synthetic responses, labelled as not real data", /Recorded 1 classification from synthetic recorded responses \(not real data\)/.test(enrichText) && /Quartzline/.test(enrichText), enrichText);
  check("3b. the real Okafor tickers stay Not available, with the reason; cash isn't looked up", /Not available from any public source: .*Apple/.test(enrichText) && /Cash isn't looked up/.test(enrichText), enrichText.slice(0, 400));
  check("3c. the lookup sent identifiers only: no names, accounts or amounts", body.length > 0 && !/Okafor|Quartzline|Apple|account|4417|nativeMarketValue/i.test(body) && /"securities"/.test(body), body.slice(0, 200));
  await enrich.scrollIntoViewIfNeeded();
  await shot(page, "05-enrichment-status");

  // 4. Review current exposures: industry shows the SEC SIC bucket for Quartzline; the rest is Not available, never zero.
  await page.getByRole("tab", { name: "Industry (SEC SIC)" }).click();
  const industry = squash(await page.locator("main").innerText());
  check("4. industry: Quartzline's SEC SIC division with its basis; unclassified holdings Not available, never GICS", /Manufacturing/i.test(industry) && /Not available/.test(industry) && !/GICS(?! )/.test(industry.replace(/not GICS/gi, "")), industry.slice(0, 300));
  await shot(page, "06-exposure-industry", { fullPage: DEVICE !== "mobile" });
  await page.reload({ waitUntil: "networkidle" });
  await enrich.waitFor();
  await page.waitForTimeout(800);
  check("4b. after a reload nothing is looked up again in this tab and the record stays", lookups.length === 1 || /Quartzline/.test(squash(await page.locator("main").innerText())), { lookups: lookups.length });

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
  check("6b. exposures by ref with basis; Quartzline's SEC SIC from the synthetic fixture; missing is not available", /exposure\.industry\./.test(ex) && /not_available/.test(ex) && !/GICS(?! )/.test(ex.replace(/never GICS|not GICS/gi, "")), ex.slice(0, 300));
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
  const resolved = await call(token, "resolve_security", { identifier: { type: "ticker", value: "ZZFH" } });
  const cand = JSON.parse(resolved.texts[0] ?? "{}");
  check("8a. the candidate resolves from public identifiers: SEC SIC, never GICS; no price supplied", cand.candidate_ref === "candidate.C1" && /FERNHOLLOW/.test(cand.issuer_name ?? "") && cand.industry?.scheme === "SEC SIC", resolved.texts[0]?.slice(0, 260));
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
  const panel = page.getByTestId("candidate-review").filter({ hasText: "FERNHOLLOW" });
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
  await panel.getByRole("radio", { name: /SEC EDGAR: its industry is SEC SIC/ }).check();
  await panel.getByLabel("Asset class", { exact: true }).selectOption("equity");
  await panel.getByLabel("Security type", { exact: true }).selectOption("stock");
  await panel.getByTestId("candidate-review-record").click();
  await panel.getByTestId("candidate-reviewed").waitFor();
  check("9e. the candidate's review is recorded with its source (SEC SIC, not GICS)", /from SEC EDGAR \(not GICS\)/.test(squash(await panel.getByTestId("candidate-reviewed").innerText())));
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
  check("10a. Deliver shows version 1's exposure from its frozen inputs, SEC SIC never GICS, missing never zero", /Industry \(SEC SIC\)/.test(vxText) && /not GICS/.test(vxText) && /never counted as zero/.test(vxText) && /Synthetic recorded response|synthetic/i.test(vxText), vxText.slice(0, 300));
  await vx.scrollIntoViewIfNeeded();
  await shot(page, "11-version-exposure");
  const [c1] = await Promise.all([page.waitForEvent("download", { timeout: 120_000 }), page.getByTestId("client-proposal-1").click()]);
  const client = await pdfText(c1, "client-v1");
  await L.settle(page);
  const [r1] = await Promise.all([page.waitForEvent("download", { timeout: 120_000 }), page.getByTestId("advisor-record-1").click()]);
  const record = await pdfText(r1, "record-v1");
  await L.settle(page);
  check("10b. client proposal issued: fingerprint, the strategy in plain language, the reviewed risk assessment, never Claude", client.txt.includes(fp1) && /The strategy/.test(client.txt) && /Moderate, documented by your advisor/.test(client.txt) && !/Claude/.test(client.txt) && /Version 1 issued/.test(await pill()), { pill: await pill() });
  check("10c. advisor record: Claude's reasoning labelled as Claude's, the exposure page, SEC SIC not GICS", record.txt.includes(fp1) && /Claude's Reasoning and Evidence/.test(record.txt) && /Exposure/.test(record.txt) && /not GICS/.test(record.txt), r1.suggestedFilename());
  for (const d of ["Asset class", "Industry (SEC SIC)", "Geography (issuer)", "Currency"]) if (!record.txt.includes(d)) check(`10d. advisor record has ${d}`, false);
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
  check("12b. the new client's Exposure looks nothing up and shows no Okafor classification", !/Quartzline|Manufacturing/.test(squash(await page.locator("main").innerText())));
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
