// Task 6 acceptance: the fictional Okafor household answers Claude's questions on the proposal screen and shares each
// answer from the same card. Rerun after the review of 47512c3: an update from another browser doesn't read as the
// answer, a reload before Retry and after sharing, an edit in another tab while sending, and a returned question named as one. Local connector build (isolated *.localhost origin, disposable PostgreSQL database), with
// the labelled MCP test client standing in for Claude. No real Claude call. Usage: node run.cjs <outDir> <desktop|mobile>
const path = require("node:path");
const fs = require("node:fs");
const crypto = require("node:crypto");
const { chromium, devices } = require("playwright");

const [OUT, DEVICE = "desktop"] = process.argv.slice(2);
fs.mkdirSync(OUT, { recursive: true });
const O = "http://connector.localhost:3976";
const RAW = "http://127.0.0.1:3976";
const CB = "http://127.0.0.1:47999/callback";
const PDF = path.join(__dirname, "..", "statement-first-onboarding-2026-12-08", "statements", "okafor-joint-brokerage-2026-11-30.pdf");
const P = DEVICE === "mobile" ? "m" : "d";
const results = [];
const log = [];
const note = (s, d = "") => {
  const line = `${new Date().toISOString().slice(11, 19)} ${s}${d ? "  " + (typeof d === "string" ? d : JSON.stringify(d)) : ""}`;
  log.push(line);
  console.log(line);
};
const check = (name, pass, detail = "") => {
  results.push({ device: DEVICE, name, pass: !!pass, detail: typeof detail === "string" ? detail : JSON.stringify(detail) });
  note(`${pass ? "PASS" : "FAIL"} ${name}`, detail);
};
let n = 0;
const shot = (page, name, opts = {}) => page.screenshot({ path: path.join(OUT, `${P}-${String(++n).padStart(2, "0")}-${name}.png`), ...opts });
const frameOn = (page, testId) => page.evaluate((id) => { const el = document.querySelector(`[data-testid="${id}"]`); if (el) { el.scrollIntoView({ block: "start" }); window.scrollBy(0, -72); } }, testId);
const shotCard = async (page, name) => { await frameOn(page, "question-card"); return shot(page, name); };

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
  return { status: r.status, isError: r.body?.result?.isError, texts: (r.body?.result?.content ?? []).map((c) => c.text) };
};
/** Claude's copy names holdings by share label (Holding 1), never by name. */
const retainIn = (text) => (text.match(/"Securities to retain","answer":"([^"]*)"/) ?? [])[1];
const revisionIn = (texts) => Number((texts.join("\n").match(/share revision: (\d+)/) ?? [])[1]);
const briefOf = async (token) => {
  const o = await call(token, "get_portfolio_overview");
  return { revision: revisionIn(o.texts), text: JSON.stringify(JSON.parse(o.texts[0]).client) };
};

/** The test client's scripted turns (not analysis): a question naming the fields it needs, or keep today's mix. */
const readBoth = async (token) => { await call(token, "get_portfolio_overview"); await call(token, "get_scope_overview"); };
const ask = async (token, rev, text, decides, fields) =>
  (await readBoth(token), call(token, "propose_allocation", { share_revision: rev, outcome: "ask_question", headline: "A question before proposing a mix", rationale: "Test client (not Claude): a scripted question for this acceptance run.", question: { text, decides, fields } }));
const maintain = async (token, rev) =>
  (await readBoth(token), call(token, "propose_allocation", {
    share_revision: rev,
    outcome: "maintain_current_mix",
    headline: `Keep today's mix for update ${rev}`,
    rationale: "Test client (not Claude): a fixed rule keeps today's mix; it stands in for Claude in this acceptance run.",
    client_basis: [{ question: "liquidity", supports: "The planned withdrawal is covered by the cash on hand." }],
  }));

(async () => {
  const browser = await chromium.launch();
  const opts = DEVICE === "mobile" ? { ...devices["iPhone 13"] } : { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 };
  const ctx = await browser.newContext(opts);
  await ctx.grantPermissions(["clipboard-read", "clipboard-write"], { origin: O });
  await ctx.route("https://claude.ai/**", (r) => r.fulfill({ status: 200, contentType: "text/html", body: "<p>Claude (intercepted in this test)</p>" }));
  const page = await ctx.newPage();
  page.setDefaultTimeout(30_000);
  page.on("dialog", (d) => d.accept());
  page.on("pageerror", (e) => note("PAGEERROR", e.message.slice(0, 300)));
  const q = (id) => page.locator(`section[data-question="${id}"]`);
  const choose = (id, name) => q(id).getByRole("button", { name, exact: true }).click();
  const card = () => page.getByTestId("question-card");
  const cardState = () => card().getAttribute("data-state");
  const waitCard = (s) => page.locator(`[data-testid="question-card"][data-state="${s}"]`).waitFor();
  const inCard = (id) => card().getByTestId(id);
  const focus = () => page.evaluate(() => window.dispatchEvent(new Event("focus")));
  const waitShare = (s) => page.locator(`[data-testid="share-control"][data-state="${s}"]`).waitFor();

  // 1. Onboarding: the Okafor statement, then goals. No withdrawal is planned yet; nothing is to be kept.
  await page.goto(`${O}/`);
  await page.getByTestId("upload-statements").click();
  await page.waitForURL((u) => u.pathname === "/onboarding");
  await page.getByTestId("household-name").fill("Okafor Household");
  await page.getByTestId("statement-file").setInputFiles(PDF);
  await page.getByTestId("commit-statement").click();
  await page.getByTestId("statement-added").waitFor();
  await page.getByTestId("continue-to-goals").click();
  await page.waitForURL(/\/onboarding\/goals$/);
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
  note("goals", await page.getByTestId("goals-status").innerText());

  // 2. The test client connects; the advisor shares update 1 from the consent page.
  const reg = await api("/api/oauth/register", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ client_name: "Fictional MCP test client", redirect_uris: [CB] }) });
  const verifier = crypto.randomBytes(32).toString("base64url");
  const challenge = crypto.createHash("sha256").update(verifier).digest("base64url");
  let landed = null;
  await page.route("http://127.0.0.1:47999/**", (r) => { landed = r.request().url(); return r.fulfill({ status: 200, contentType: "text/html", body: "<p>Test client callback</p>" }); });
  await page.goto(`${O}/oauth/authorize?${new URLSearchParams({ response_type: "code", client_id: reg.body.client_id, redirect_uri: CB, state: "s", code_challenge: challenge, code_challenge_method: "S256", resource: `${O}/api/mcp` })}`);
  const consent = page.getByTestId("connector-share");
  await consent.waitFor();
  check("setup. nothing required before the first share", (await page.getByTestId("share-checks-required").count()) === 0 && (await consent.isEnabled()));
  await consent.click();
  await page.waitForURL((u) => u.host === "127.0.0.1:47999");
  await page.unroute("http://127.0.0.1:47999/**");
  const tok = await api("/api/oauth/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "authorization_code", code: new URL(landed).searchParams.get("code"), code_verifier: verifier, client_id: reg.body.client_id, redirect_uri: CB }).toString() });
  const token = tok.body.access_token;
  await page.goto(`${O}/copilot`);
  await waitShare("saved");
  const scope1 = await call(token, "get_scope_overview");
  check("setup. update 1 is saved and read by the test client", revisionIn(scope1.texts) === 1, { revision: revisionIn(scope1.texts) });

  // 3. Question 1, about update 1: a withdrawal. The currency is missing, so Share stays off until it is chosen inline.
  const q1 = await ask(token, 1, "Do the Okafors plan to take money out in the next year? If so, how much, in which currency and when?", "How much cash the mix must hold, and when.", ["liquidity"]);
  check("Q1. the test client's question is accepted for update 1", q1.isError === false, q1.texts.join(" ").slice(0, 160));
  // The advisor follows the review link Claude passes on; later questions and proposals arrive on the same page.
  const link = (q1.texts.join(" ").match(/http\S+\/copilot\?share=[^\s)]+/) ?? [])[0];
  note("review link", link);
  await page.goto(link);
  await waitCard("open");
  const pill = await card().innerText();
  check("Q1. the question is on the proposal screen, with what it decides", /Additional information required/.test(pill) && /Claude asked about update 1/.test(pill) && /It decides how much cash the mix must hold/i.test(pill), pill.split("\n").slice(0, 5));
  check("Q1. one primary next action: the page's step adds no second button", (await page.getByTestId("proposal-primary").count()) === 0, await page.getByTestId("proposal-primary").count());
  await shotCard(page, "q1-asked");

  // K. The share's status and timeline name what Claude returned: a question, not a proposal.
  const tabK = await ctx.newPage();
  await tabK.goto(`${O}/copilot`);
  await tabK.locator('[data-testid="share-control"]').waitFor();
  const kText = await tabK.locator('[data-testid="share-control"]').innerText();
  check("K. a returned question reads Question returned for update 1, with Answer the question; never Proposal returned", /Question returned for update 1/.test(kText) && /Answer the question/.test(kText) && !/Proposal returned/.test(kText), kText.split("\n").slice(0, 6));
  await tabK.locator('[data-testid="share-control"]').screenshot({ path: path.join(OUT, `${P}-${String(++n).padStart(2, "0")}-k-question-returned.png`) });
  await tabK.close();
  await page.bringToFront();

  const liq = card().locator('section[data-question="liquidity"]');
  await liq.getByRole("button", { name: "Planned withdrawal", exact: true }).click();
  await page.locator("#qc-liquidity-amount").fill("150000");
  await page.locator("#qc-liquidity-amount").blur();
  await liq.getByRole("button", { name: "Within 1 year", exact: true }).click();
  await inCard("question-required").waitFor();
  const req = await inCard("question-required").innerText();
  check("A. missing withdrawal currency: required beside the answer; Share is off", /currency/i.test(req) && (await inCard("question-share").isDisabled()), req.split("\n").slice(0, 3));
  await shotCard(page, "a-currency-required");
  await inCard("fix-withdrawal-currency").selectOption("USD");
  await inCard("question-required").waitFor({ state: "detached" });
  await inCard("question-preview").locator("summary").first().click();
  const preview = await inCard("question-preview").innerText();
  check("Q1. details on demand: what Claude will receive opens in the card", preview.length > 40, preview.split("\n").slice(0, 3));
  check("Q1. not sent without authorization: Share is off until the consent tick", await inCard("question-share").isDisabled());
  await inCard("question-preview").locator("summary").first().click();

  // 4. A failed share, a reload, then retry. The request never reaches the server; the copy waits across the reload;
  //    Retry saves update 2 once. After sharing, a reload shows the next step, not the answered question.
  await page.route("**/api/connector", (r) => ((r.request().postDataJSON?.() ?? {}).action === "update" ? r.abort("connectionrefused") : r.continue()));
  await inCard("question-consent").check();
  await inCard("question-share").click();
  await waitCard("failed");
  const rFail = revisionIn((await call(token, "get_scope_overview")).texts);
  check("E. a failed share: Not shared yet, Retry; nothing saved on the server", (await inCard("question-retry").isVisible()) && /Not shared yet/.test(await card().innerText()) && rFail === 1, { revision: rFail });
  await shotCard(page, "e-share-failed");
  await page.unroute("**/api/connector");
  await page.reload();
  await waitCard("failed");
  check("E. after a reload, the waiting copy is still there with Retry", await inCard("question-retry").isVisible());
  await shotCard(page, "e-after-reload-retry");
  await inCard("question-retry").click();
  await waitCard("saved");
  const b2 = await briefOf(token);
  const saved = await card().innerText();
  check("E. Retry saved the answer as update 2, once", b2.revision === 2 && /USD 150,000/.test(saved) && /Answer shared/.test(saved), { revision: b2.revision, card: saved.split("\n").slice(0, 4) });
  check("Q1. Claude's copy has the USD 150,000 withdrawal", /150,000/.test(b2.text) && /USD/.test(b2.text));
  await focus();
  await waitCard("retrieved");
  check("Q1. retrieved: the card shows Claude retrieved update 2, with Continue in Claude", /Claude retrieved update 2/.test(await card().innerText()) && (await inCard("question-continue").isVisible()), (await card().innerText()).split("\n").slice(0, 3));
  await shotCard(page, "q1-answer-retrieved");
  // After a reload: saving update 2 replaced Claude's question on the server, so the page doesn't bring back an answered
  // question. It shows the share's state and the one next step: ask Claude to continue.
  await page.reload();
  await page.getByTestId("share-continue-prompt").waitFor();
  const afterReload = await page.locator("main").innerText();
  check("E. after a reload, the answered question isn't shown again: Claude has update 2, ask Claude to continue", (await card().count()) === 0 && /update 2/.test(await page.getByTestId("share-control").innerText()) && !/Proposal returned|Question returned/.test(afterReload), (await page.getByTestId("share-control").innerText()).split("\n").slice(0, 3));
  await frameOn(page, "share-control");
  await shot(page, "e-after-share-reload");

  // 5. Question 2 in the same conversation, about update 2: a known fact to confirm and a tax fact that isn't known.
  const q2 = await ask(token, 2, "Is it still the case that the Okafors want to keep no particular investments, and is Account 1 taxable, tax-deferred or tax-free?", "Which positions can be sold, and the tax cost of selling them.", ["securitiesToRetain", "account_tax_treatment"]);
  check("Q2. the second question is accepted for update 2", q2.isError === false, q2.texts.join(" ").slice(0, 160));
  await focus();
  await page.locator('[data-testid="question-card"][data-state="open"]').waitFor();
  const q2text = await inCard("question-text").innerText();
  check("G. a second question in the same conversation replaces the answered one", /keep no particular investments/.test(q2text) && /Claude asked about update 2/.test(await card().innerText()), q2text);
  const onRecord = await inCard("answer-on-record").first().innerText();
  // Reviewed at onboarding and unchanged: shown as on record and reviewed, with nothing to re-enter. Sharing it is the
  // confirmation (the prototype's rule). An unreviewed answer gets a Confirm button instead (step 6).
  check("B. a known fact only needs confirmation: On record now: None, Reviewed; nothing to re-enter", /On record now: None/.test(onRecord) && /Reviewed/.test(onRecord) && (await inCard("answer-confirm").count()) === 0, onRecord);
  await shotCard(page, "q2-asked");
  const accountRows = await inCard("answer-account").count();
  note("account rows", accountRows);
  await inCard("answer-account-select").first().selectOption("unknown");
  await inCard("answer-account-save").first().click();
  const acct = await inCard("answer-account").first().innerText();
  check("C. an explicitly unknown tax fact is recorded as Unknown", /Unknown/.test(acct), acct);
  check("B/C. both recorded: consent can be given", await inCard("question-consent").isEnabled());
  await shotCard(page, "bc-confirmed-and-unknown");

  // 6. An answer edited while sharing. The update is held; another tab changes the positions to keep. Update 3 holds
  //    the authorized answer; the card says what Claude received and what changed since (the other tab's edit isn't
  //    reviewed, so Claude wouldn't receive it yet).
  let release;
  const held = new Promise((r) => (release = r));
  await page.route("**/api/connector", async (r) => {
    if ((r.request().postDataJSON?.() ?? {}).action === "update") await held;
    return r.continue();
  });
  await inCard("question-consent").check();
  await inCard("question-share").click();
  await waitCard("sending");
  check("F. sending: Sending your answer as update 3", /Sending your answer as update 3/.test(await inCard("question-sending").innerText()), await inCard("question-sending").innerText());
  await shotCard(page, "f-sending");
  const other = await ctx.newPage();
  await other.goto(`${O}/client-objectives`);
  await other.locator("#dq-securitiesToRetain-list").fill("Apple Inc.");
  await other.locator("#dq-securitiesToRetain-list").blur();
  await other.waitForTimeout(600); // recorded there, not reviewed
  await other.close();
  release();
  await page.bringToFront();
  await waitCard("changed");
  await page.unroute("**/api/connector");
  const b3 = await briefOf(token);
  const changed = await card().innerText();
  check("F. update 3 holds the authorized answer (nothing kept), not the edit made while sending", b3.revision === 3 && retainIn(b3.text) === "None" && /tax_treatment[^,]*unknown|Unknown/i.test(b3.text), { revision: b3.revision, retain: retainIn(b3.text) });
  check("F. the card shows Changed since sharing: what Claude received (None) and that the edit isn't included yet", /Changed since sharing/.test(changed) && /None/.test(await inCard("answer-received").innerText()) && /Not included yet/.test(await inCard("answer-unshared").innerText()), changed.split("\n").slice(0, 8));
  const onRecordNow = await inCard("answer-on-record").first().innerText();
  check("B. the unreviewed change is on record with Confirm", /On record now: Apple Inc/.test(onRecordNow) && (await inCard("answer-confirm").count()) === 1, onRecordNow);
  await shotCard(page, "f-changed-since-sharing");
  await inCard("answer-confirm").click();
  check("B. Confirm records the review in place", /Reviewed/.test(await inCard("answer-on-record").first().innerText()) && (await inCard("answer-confirm").count()) === 0);
  await inCard("question-consent").check();
  check("F. one action: Share the change with Claude", (await inCard("question-share").innerText()).trim() === "Share the change with Claude");
  await inCard("question-share").click();
  await waitCard("saved");
  const b4 = await briefOf(token);
  check("F. the change is shared as update 4 (masked: the kept position is a share label, not its name)", b4.revision === 4 && retainIn(b4.text) === "Holding 1" && !/Apple/.test(b4.text), { revision: b4.revision, retain: retainIn(b4.text) });
  const fShared = await card().innerText();
  check("F. Answer shared names the kept position from update 4's copy (Apple Inc.), not a share label", /Answer shared/.test(fShared) && /Apple Inc/.test(await inCard("answer-received").innerText()) && !/Holding 1/.test(fShared), fShared.split("\n").slice(0, 5));
  await shotCard(page, "f-change-shared");

  // J. An update this browser has no record of: the advisor's second browser (same workspace and sign-in, none of this
  //    browser's share receipts) changes the time horizon and shares update 5. A newer revision alone proves nothing,
  //    so the card says it can't confirm what update 5 contained and offers Share again; it doesn't show Answer shared.
  const state = await ctx.storageState();
  for (const o of state.origins) o.localStorage = o.localStorage.filter((e) => !e.name.startsWith("stratovell-share-receipt:") && !e.name.startsWith("stratovell-share-outbox:"));
  const ctxB = await browser.newContext({ ...opts, storageState: state });
  const tabJ = await ctxB.newPage();
  await tabJ.goto(`${O}/client-objectives`);
  await tabJ.locator("#dq-timeHorizon-years").fill("16");
  await tabJ.locator("#dq-timeHorizon-years").blur();
  await tabJ.getByTestId("record-review").click();
  // The share's review link with update=1 (the objectives page's own Continue link is per tab).
  await tabJ.goto(`${link}&update=1`);
  await tabJ.locator('[data-testid="share-control"][data-state="changed"]').waitFor();
  await tabJ.getByTestId("share-consent").check();
  await tabJ.getByTestId("proposal-primary").click();
  await tabJ.locator('[data-testid="share-control"][data-state="saved"]').waitFor();
  const rJ = revisionIn((await call(token, "get_scope_overview")).texts);
  await ctxB.close();
  await page.bringToFront();
  await focus();
  await waitCard("unconfirmed");
  const jText = await card().innerText();
  check("J. an update from another browser isn't taken as the answer: the card says it can't confirm what update 5 contained and offers Share; no Answer shared", rJ === 5 && /Update 5 was saved after Claude asked, but this browser has no record of what it contained/.test(jText) && !/Answer shared/.test(jText) && (await inCard("question-share").count()) === 1, { revision: rJ, card: jText.split("\n").slice(0, 6) });
  await shotCard(page, "j-update-from-another-browser");

  // 7. A newly returned proposal replaces the answered question.
  const p4 = await maintain(token, 5);
  check("H. the test client returns a proposal for update 5", p4.isError === false, p4.texts.join(" ").slice(0, 160));
  await focus();
  await page.waitForFunction(() => document.querySelector('[data-testid="draft-provenance"]')?.textContent === "Returned for update 5." && !document.querySelector('[data-testid="question-card"]'));
  check("H. the proposal replaces the question: no question card, returned for update 5", (await card().count()) === 0 && (await page.getByTestId("draft-provenance").innerText()) === "Returned for update 5.", await page.getByTestId("draft-provenance").innerText());
  await frameOn(page, "draft-provenance");
  await shot(page, "h-proposal-replaces-question");

  // 8. A later change is shared as update 6, and Claude asks about a holding the share doesn't have. The first draft
  //    lookup fails: the page keeps what it shows and offers Check again; it isn't read as the share ending.
  await page.goto(`${O}/client-objectives`);
  await page.locator("#dq-liquidity-amount").fill("120000");
  await page.locator("#dq-liquidity-amount").blur();
  await page.getByTestId("record-review").click();
  await page.getByTestId("continue-to-share").click();
  await page.waitForURL(/\/copilot\?share=.*&update=1/);
  await waitShare("changed");
  await page.getByTestId("share-consent").check();
  await page.getByTestId("proposal-primary").click();
  await waitShare("saved");
  const r5 = revisionIn((await call(token, "get_scope_overview")).texts);
  check("setup. the change is shared as update 6 from the share control", r5 === 6, { revision: r5 });
  await page.route("**/api/connector", (r) => ((r.request().postDataJSON?.() ?? {}).action === "draft" ? r.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ error: "unavailable", code: "unavailable", retryable: true }) }) : r.continue()));
  const q3 = await ask(token, 6, "What did the Okafors pay for Holdings 2 and 99?", "The tax cost of selling them.", ["cost_basis"]);
  check("Q3. the third question is accepted for update 6", q3.isError === false, q3.texts.join(" ").slice(0, 160));
  await focus();
  await page.getByTestId("share-lookup-again").waitFor();
  const body = await page.locator("main").innerText();
  check("I. a failed draft lookup: Check again, and not Sharing stopped", !/Sharing stopped/.test(body) && (await page.getByTestId("share-control").count()) === 1, (await page.getByTestId("share-lookup-again").locator("xpath=..").innerText()).slice(0, 200));
  await frameOn(page, "share-lookup-again");
  await shot(page, "i-draft-lookup-failed");
  await page.unroute("**/api/connector");
  await page.getByTestId("share-lookup-again").click();
  await waitCard("unclear");
  const unclear = await inCard("question-unclear").innerText();
  check("I. Check again recovers the returned question", /Holdings 2 and 99/.test(await inCard("question-text").innerText()));
  check("D. an ambiguous holding reference: nothing offered to edit; ask Claude which it means", /Holding 99/.test(unclear) && (await inCard("question-fields").count()) === 0 && (await inCard("question-share").count()) === 0, unclear);
  await shotCard(page, "d-unclear-holding");

  await shot(page, "final-full", { fullPage: true });
  fs.writeFileSync(path.join(OUT, `${P}-results.json`), JSON.stringify(results, null, 1));
  fs.writeFileSync(path.join(OUT, `${P}-log.txt`), log.join("\n") + "\n");
  await browser.close();
  process.exit(results.every((r) => r.pass) ? 0 : 1);
})().catch(async (e) => {
  note("FAILED", e.message.slice(0, 600));
  fs.writeFileSync(path.join(OUT, `${P}-results.json`), JSON.stringify(results, null, 1));
  fs.writeFileSync(path.join(OUT, `${P}-log.txt`), log.join("\n") + "\n");
  process.exit(2);
});
