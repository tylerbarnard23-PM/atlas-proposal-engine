// Shared helpers for the Proposal stage (Task 7) and end-to-end (Tasks 7, 7b, 8) browser runs. The fictional Okafor
// household, the real connector on an isolated *.localhost origin, and the labelled MCP test client standing in for
// Claude. No model, no real Claude call.
const path = require("node:path");
const fs = require("node:fs");
const crypto = require("node:crypto");

const O = process.env.ORIGIN ?? "http://proposal.localhost:3979";
const RAW = O.replace(/\/\/[^/:]+/, "//127.0.0.1");
const CB = "http://127.0.0.1:47998/callback";
const PDF = path.join(__dirname, "..", "statement-first-onboarding-2026-12-08", "statements", "okafor-joint-brokerage-2026-11-30.pdf");

function recorder(OUT, DEVICE, prefix) {
  fs.mkdirSync(OUT, { recursive: true });
  const results = [];
  const log = [];
  let n = 0;
  const note = (s, d = "") => {
    const line = `${new Date().toISOString().slice(11, 19)} ${s}${d ? "  " + (typeof d === "string" ? d : JSON.stringify(d)) : ""}`;
    log.push(line);
    console.log(line);
  };
  const check = (name, pass, detail = "") => {
    results.push({ device: DEVICE, name, pass: !!pass, detail: typeof detail === "string" ? detail : JSON.stringify(detail) });
    note(`${pass ? "PASS" : "FAIL"} ${name}`, detail);
  };
  const shot = (page, name, opts = {}) => page.screenshot({ path: path.join(OUT, `${prefix}-${String(++n).padStart(2, "0")}-${name}.png`), ...opts });
  const save = () => {
    fs.writeFileSync(path.join(OUT, `${prefix}-results.json`), JSON.stringify(results, null, 2));
    fs.writeFileSync(path.join(OUT, `${prefix}-log.txt`), log.join("\n") + "\n");
    return results.filter((r) => !r.pass).length;
  };
  return { note, check, shot, save, results };
}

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
const revisionIn = (texts) => Number((texts.join("\n").match(/share revision: (\d+)/) ?? [])[1]);
const revisionOf = async (token) => revisionIn((await call(token, "get_scope_overview")).texts);
const readBoth = async (token) => {
  await call(token, "get_portfolio_overview");
  await call(token, "get_scope_overview");
};
/** The test client's scripted turns (not analysis). */
const ask = async (token, rev, text, decides, fields) =>
  (await readBoth(token), call(token, "propose_allocation", { share_revision: rev, outcome: "ask_question", headline: "A question before proposing a mix", rationale: "Test client (not Claude): a scripted question for this acceptance run.", question: { text, decides, fields } }));
const maintain = async (token, rev) =>
  (await readBoth(token),
  call(token, "propose_allocation", {
    share_revision: rev,
    outcome: "maintain_current_mix",
    headline: `Keep today's mix for update ${rev}`,
    rationale: "Test client (not Claude): a fixed rule keeps today's mix; it stands in for Claude in this acceptance run.",
    client_basis: [{ question: "liquidity", supports: "The planned withdrawal is covered by the cash on hand." }],
  }));

async function newPage(browser, devices, DEVICE, note) {
  const opts = DEVICE === "mobile" ? { ...devices["iPhone 13"] } : { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 };
  const ctx = await browser.newContext(opts);
  await ctx.grantPermissions(["clipboard-read", "clipboard-write"], { origin: O });
  await ctx.route("https://claude.ai/**", (r) => r.fulfill({ status: 200, contentType: "text/html", body: "<p>Claude (intercepted in this test)</p>" }));
  const page = await ctx.newPage();
  page.setDefaultTimeout(30_000);
  page.on("dialog", (d) => d.accept());
  page.on("pageerror", (e) => note("PAGEERROR", e.message.slice(0, 300)));
  return { ctx, page, opts };
}

/** Statement upload, then goals: no withdrawal planned, nothing to keep. */
async function onboard(page, note) {
  const q = (id) => page.locator(`section[data-question="${id}"]`);
  const choose = (id, name) => q(id).getByRole("button", { name, exact: true }).click();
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
}

/** The test client registers and the advisor shares update 1 on the consent page. Returns the access token. */
async function connect(page) {
  const reg = await api("/api/oauth/register", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ client_name: "Fictional MCP test client", redirect_uris: [CB] }) });
  const verifier = crypto.randomBytes(32).toString("base64url");
  const challenge = crypto.createHash("sha256").update(verifier).digest("base64url");
  let landed = null;
  await page.route("http://127.0.0.1:47998/**", (r) => {
    landed = r.request().url();
    return r.fulfill({ status: 200, contentType: "text/html", body: "<p>Test client callback</p>" });
  });
  await page.goto(`${O}/oauth/authorize?${new URLSearchParams({ response_type: "code", client_id: reg.body.client_id, redirect_uri: CB, state: "s", code_challenge: challenge, code_challenge_method: "S256", resource: `${O}/api/mcp` })}`);
  const consent = page.getByTestId("connector-share");
  await consent.waitFor();
  await consent.click();
  await page.waitForURL((u) => u.host === "127.0.0.1:47998");
  await page.unroute("http://127.0.0.1:47998/**");
  const tok = await api("/api/oauth/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "authorization_code", code: new URL(landed).searchParams.get("code"), code_verifier: verifier, client_id: reg.body.client_id, redirect_uri: CB }).toString() });
  return tok.body.access_token;
}

const settle = (page) => page.waitForLoadState("networkidle").catch(() => {}).then(() => page.waitForTimeout(400));
const focusEvent = (page) => page.evaluate(() => window.dispatchEvent(new Event("focus")));
const active = (page) => page.evaluate(() => {
  const a = document.activeElement;
  return a ? `${a.tagName}${a.id ? "#" + a.id : ""}${a.getAttribute("data-testid") ? "[" + a.getAttribute("data-testid") + "]" : ""}:${(a.textContent ?? "").trim().slice(0, 50)}` : "";
});
const fillFullName = async (page) => {
  await page.goto(`${O}/client-profile`);
  await page.locator('xpath=//label[normalize-space()="Full name"]/following-sibling::input[1]').fill("Daniel Okafor");
  await page.locator('xpath=//label[normalize-space()="Full name"]/following-sibling::input[1]').blur();
};

module.exports = { O, RAW, recorder, api, call, revisionOf, ask, maintain, newPage, onboard, connect, settle, focusEvent, active, fillFullName };
