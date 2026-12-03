// Helpers for record.cjs, taken from docs/evidence/share-references-125-2026-12-03/evidence-run.cjs: the labelled MCP test
// client (a stand-in for Claude, local *.localhost checks only) and the sample journey. Fictional data only.
// Fictional sample data. Usage: node evidence-run.cjs <outDir> <desktop|phone>
const { chromium, devices } = require("playwright");
const { execFileSync } = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const OUT = process.env.OUT || "."; 
const DEVICE = "desktop";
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

module.exports = { ORIGIN, api, call, connect, proposeCash, linkIn, waitStep, headlineIs, sampleState, holdingOrder, approveAll, collapse };
