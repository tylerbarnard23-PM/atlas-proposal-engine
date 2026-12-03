// #123: Claude's list references in a returned draft ("Holdings 18 and 9", "Holdings 1, 2 and 4", as in the owner's
// live Claude web test of 663a60d), through review, Add, approval, an approved version and the issued final PDF,
// whose text is extracted with pdftotext. Then ambiguous references (Codex's examples), each kept whole, flagged with
// the same warning on review and on Recommendations, and never part-translated.
// The built app on an isolated *.localhost origin with PGlite; Use in Claude switched on for this local check only.
// A scripted MCP test client stands in for Claude (a loopback return address, accepted only on a local check,
// labelled a test client everywhere) and writes the list references itself. Claude's pages are intercepted.
// Fictional sample data. Usage: node evidence-run.cjs <outDir> <desktop|phone>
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
const shot = async (page, name, fullPage = false) => (/^j\d/.test(name) ? page.screenshot({ path: path.join(OUT, `${P}-${name}`), fullPage }) : undefined);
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
async function proposeCash(token, title, words = {}) {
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
    rationale: words.rationale ?? "Test client (not Claude): a fixed rule raises a small amount of cash from the largest freely saleable equity position for the planned withdrawal.",
    client_basis: [{ question: "liquidity", supports: "The planned withdrawal falls within a year." }],
    proposed_weights: weights,
    alternative: { summary: "Keep today's mix: the withdrawal would then come from selling equities when it falls due." },
    groups: [{ title: title ?? "Raise cash from the equity position", rationale: words.groupRationale ?? "The proceeds stay as cash in the same account.", legs: [{ holding_id: pick.holding_id, change: "reduce", amount }] }],
  });
}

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

const collapse = (s) => s.replace(/\s+/g, " ");
const LABELS = /Holdings? \d|Accounts? \d/;
const sampleState = async (page) => JSON.parse(await ls(page, "stratovell-sample-workspace")).state;
/** The share's holding order, worked out independently from this browser's workspace: the scope's accounts, then their holdings in order. */
function holdingOrder(ws) {
  const chosen = ws.workingDraft.scopeAccountIds;
  const scope = new Set(ws.accounts.filter((a) => !a.isLiabilityAccount && (chosen == null || chosen.includes(a.id))).map((a) => a.id));
  return ws.holdings.filter((h) => scope.has(h.accountId)).map((h) => h.assetName);
}
/** Approve every pending action on Recommendations. */
async function approveAll(page) {
  await page.goto(`${ORIGIN}/recommendations`);
  const approve = page.getByRole("button", { name: "Approve", exact: true });
  await approve.first().waitFor();
  while ((await approve.count()) > 0) {
    await approve.first().click();
    await page.waitForTimeout(200);
  }
}

async function journeyJ(browser) {
  const { ctx, page } = await sampleVisitor(browser);
  const names = holdingOrder(await sampleState(page));
  const n = (i) => names[i - 1];
  const ONE_TWO_FOUR = `${n(1)}, ${n(2)} and ${n(4)}`;
  const EIGHTEEN_NINE = `${n(18)} and ${n(9)}`;
  const WORDS = {
    rationale: `Holdings 18 and 9 have no recorded cost basis, so they are left for a review in 2027. Test client (not Claude): a fixed rule raises USD 10,000 of cash.`,
    groupRationale: "Holdings 1, 2 and 4 are the largest positions; the USD 10,000 comes from the largest freely saleable equity, and stays as cash in the same account.",
  };

  // 1. Share; the test client reads the inputs and returns a draft naming holdings by the share's labels, in lists.
  const token = await connect(page, async () => {});
  const overview = await call(token, "get_portfolio_overview");
  const scope = await call(token, "get_scope_overview");
  const positions = JSON.parse(scope.texts[0]).positions.filter((p) => !p.proposed_only);
  const seen = overview.texts.join("\n") + scope.texts.join("\n");
  const leaked = names.filter((x) => x.length > 4 && seen.includes(x));
  check(
    "J1. The share is anonymized: the client's tools see Holding 1 … Holding N for the scope's holdings, and none of their names",
    positions.length === names.length && names.length >= 18 && new Set([1, 2, 4, 9, 18].map(n)).size === 5 && leaked.length === 0 && seen.includes("Holding 18"),
    { holdings: names.length, positions: positions.length, leaked, expected: { 1: n(1), 2: n(2), 4: n(4), 9: n(9), 18: n(18) } }
  );
  const link = linkIn((await proposeCash(token, "Raise cash for the planned withdrawal (list references)", WORDS)).texts);

  // 2. Advisor review: the names in the order written, with punctuation and numbers; nothing flagged.
  await page.goto(link);
  await headlineIs(page, "Raise cash for the planned withdrawal (list references)");
  const review = collapse(await page.getByTestId("allocation-review").innerText());
  check(
    'J2. Review: "Holdings 18 and 9" and "Holdings 1, 2 and 4" read as the investments, in order, with punctuation and numbers kept; nothing flagged',
    review.includes(`${EIGHTEEN_NINE} have no recorded cost basis, so they are left for a review in 2027.`) &&
      review.includes(`${ONE_TWO_FOUR} are the largest positions; the USD 10,000 comes from`) &&
      !LABELS.test(review) &&
      (await page.getByTestId("allocation-unresolved-refs").count()) === 0,
    { ONE_TWO_FOUR, EIGHTEEN_NINE }
  );
  await page.locator(`text=${n(18)} and`).first().scrollIntoViewIfNeeded();
  await shot(page, "j01-review-names-in-order.png");

  // 3. Explicit Add, then approval on Recommendations: the actions carry the names, and nothing is flagged.
  await page.getByTestId("allocation-add").first().click();
  await waitStep(page, "approve");
  const added = (await sampleState(page)).recommendations.filter((r) => r.origin?.source === "test_client");
  await approveAll(page);
  const recs = collapse(await page.locator("main").innerText());
  check(
    "J3. Add, then approval: Recommendations shows the names in order and no reference to check",
    added.length >= 2 && added.every((r) => !r.approvedByAdvisor) && recs.includes(ONE_TWO_FOUR) && recs.includes(EIGHTEEN_NINE) && !LABELS.test(recs) && (await page.getByTestId("rec-unresolved-refs").count()) === 0
  );
  await page.locator(`text=${ONE_TWO_FOUR}`).first().scrollIntoViewIfNeeded();
  await shot(page, "j02-approved-names.png");

  // 4. Readiness (the sample's own items), the approved version and the final PDF; its text extracted with pdftotext.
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
  await page.locator("#version-note").fill("Fictional approval of a draft with list references, returned through the test client.");
  await approveVersion.click();
  await page.getByRole("button", { name: "Issue final PDF" }).first().waitFor();
  const dl = page.waitForEvent("download");
  await page.getByRole("button", { name: "Issue final PDF" }).first().click();
  const pdfPath = path.join(require("node:os").tmpdir(), `${P}-j-final-proposal.pdf`);
  await (await dl).saveAs(pdfPath);
  const text = collapse(execFileSync("pdftotext", [pdfPath, "-"], { encoding: "utf8" }));
  const v1 = (await sampleState(page)).snapshots.at(-1);
  const frozen = JSON.stringify(v1);
  fs.writeFileSync(path.join(OUT, `${P}-j-final-pdf-excerpts.txt`), [EIGHTEEN_NINE, ONE_TWO_FOUR].map((p) => { const i = text.indexOf(p); return i < 0 ? `(not found) ${p}` : text.slice(Math.max(0, i - 40), i + p.length + 120); }).join("\n\n") + "\n");
  check(
    "J4. The issued final PDF's extracted text names both lists' investments in order, with the sentences intact, and no share label",
    fs.readFileSync(pdfPath).subarray(0, 5).toString() === "%PDF-" &&
      text.includes(v1.fingerprint) &&
      text.includes(`${EIGHTEEN_NINE} have no recorded cost basis, so they are left for a review in 2027.`) &&
      text.includes(`${ONE_TWO_FOUR} are the largest positions; the USD 10,000 comes from the largest freely saleable equity`) &&
      !LABELS.test(text),
    { version: v1.version, fingerprint: v1.fingerprint }
  );

  // 5. A second share whose draft holds the ambiguous phrases from Codex's re-review of a95512b, beside a clear one:
  // each ambiguous phrase is kept whole and flagged, never part-translated, with the same warning on both screens.
  const AMBIGUOUS = ["Holdings 2 and 99", "Holdings 1 and 2 and 4", "Holdings 1/2", "Holdings 1,002", "Holdings 1 to 3"];
  const RATIONALE2 = "Holdings 2 and 99 are concentrated. Compare Holdings 1 and 2 and 4. Trim Holdings 1/2 by 5%; Holdings 1,002 shares; Holdings 1 to 3 are equity; Holdings 18 and 9 stay as they are.";
  const token2 = await connect(page, async () => {});
  const out2 = (await call(token2, "get_portfolio_overview")).texts.join("\n") + (await call(token2, "get_scope_overview")).texts.join("\n");
  const link2 = linkIn((await proposeCash(token2, "Second proposal (ambiguous references)", { rationale: RATIONALE2 })).texts);
  check("J5. The second share is anonymized too: the approved actions go out without their names or rationale", !out2.includes(n(18)) && !out2.includes("have no recorded cost basis") && !out2.includes(n(1)));
  await page.goto(link2);
  await headlineIs(page, "Second proposal (ambiguous references)");
  const flag = page.getByTestId("allocation-unresolved-refs");
  const review2 = collapse(await page.getByTestId("allocation-review").innerText());
  const reviewWarning = (await flag.count()) === 1 ? collapse(await flag.innerText()) : "";
  const quoted = (w) => [...w.matchAll(/\u201c([^\u201d]+)\u201d/g)].map((x) => x[1]);
  // Any name standing next to a label it was split from would be a part-translation.
  const partial = new RegExp(`${n(1)}/|${n(1)},${n(2)}|${n(1)},0|${n(1)} and ${n(2)} and 4|${n(1)} to 3|${n(2)} and 99`);
  check(
    "J6. Review: each ambiguous phrase is kept whole and listed in the warning; the clear one in the same text is translated; nothing is part-translated",
    JSON.stringify(quoted(reviewWarning)) === JSON.stringify(AMBIGUOUS) &&
      review2.includes(RATIONALE2.replace("Holdings 18 and 9", EIGHTEEN_NINE)) &&
      !partial.test(review2),
    { warning: reviewWarning }
  );
  await flag.scrollIntoViewIfNeeded();
  await shot(page, "j03-ambiguous-flagged.png");
  await page.getByTestId("allocation-add").first().click();
  await page.waitForTimeout(800);
  await page.goto(`${ORIGIN}/recommendations`);
  const note = page.getByTestId("rec-unresolved-refs");
  await note.first().waitFor();
  const recsWarnings = (await note.allInnerTexts()).map(collapse);
  const recs2 = collapse(await page.locator("main").innerText());
  check(
    "J7. Recommendations shows the same complete warning, word for word, before approval; nothing is part-translated",
    recsWarnings.length === 1 && recsWarnings[0] === reviewWarning && !partial.test(recs2),
    { recommendations: recsWarnings }
  );
  await note.first().scrollIntoViewIfNeeded();
  await shot(page, "j04-check-before-approving.png");
  const after = await sampleState(page);
  check("J8. The approved version is unchanged", JSON.stringify(after.snapshots.find((s) => s.id === v1.id)) === frozen && after.snapshots.length === 1);
  await ctx.close();
}

let browser;
(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  browser = await chromium.launch();
  await journeyJ(browser);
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
