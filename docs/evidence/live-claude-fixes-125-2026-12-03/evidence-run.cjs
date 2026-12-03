// #123: fixes from the owner's live Claude web test of 663a60d (3 Dec 2026, fictional Blackwell sample) and Codex's
// re-review of 663a60d (#125).
//   G. Copy the address and open Claude, under Chrome's focus rule as the live test met it (a clipboard write from a
//      page is refused once Claude's tab has opened); the manual fallback when copying isn't allowed; a blocked tab.
//   H. A returned review link opens on the draft itself; adding and approving stay explicit. Allocation percentages
//      are shown rounded on Recommendations while the stored weights keep full precision.
//   I. Codex's timing case: a share lookup read before Stop sharing and answered after it (success and error) doesn't
//      bring the stopped draft back.
// The built app on an isolated *.localhost origin with PGlite; Use in Claude switched on for this local check only.
// A scripted MCP test client stands in for Claude (a loopback return address, accepted only on a local check,
// labelled a test client everywhere). Claude's pages are intercepted. Fictional data.
// Usage: node evidence-run.cjs <outDir> <desktop|phone>   (ONLY=G|H|I runs one journey)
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
const shot = async (page, name, fullPage = false) => (/^[ghi]\d/.test(name) ? page.screenshot({ path: path.join(OUT, `${P}-${name}`), fullPage }) : undefined);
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


/** Chrome's focus rule, as the live test met it: once another tab has opened, this page's clipboard write is refused. */
const CHROME_FOCUS_RULE = () => {
  const open = window.open.bind(window);
  window.__opened = false;
  window.open = (...a) => {
    window.__opened = true;
    return open(...a);
  };
  const write = navigator.clipboard.writeText.bind(navigator.clipboard);
  navigator.clipboard.writeText = (t) => (window.__opened ? Promise.reject(new DOMException("Document is not focused.", "NotAllowedError")) : write(t));
};
const clipboard = (page) => page.evaluate(() => navigator.clipboard.readText());
const resetClipboard = (page) =>
  page.evaluate(async () => {
    window.__opened = false;
    await navigator.clipboard.writeText("(nothing copied yet)");
  });
const ADDRESS = `${ORIGIN}/api/mcp`;

async function journeyG(browser) {
  // G1–G2: copying under Chrome's focus rule, from the main action and from the connection steps.
  {
    const { ctx, page } = await newVisitor(browser);
    await ctx.addInitScript(CHROME_FOCUS_RULE);
    await page.goto(`${ORIGIN}/`);
    await page.getByTestId("try-sample").click();
    await waitStep(page, "claude");
    await resetClipboard(page);
    let popup = ctx.waitForEvent("page");
    await page.getByTestId("proposal-primary").click();
    let claude = await popup;
    await claude.waitForLoadState();
    await page.locator('[data-testid="proposal-address-copy"]').waitFor();
    const state1 = await page.getByTestId("proposal-address-copy").getAttribute("data-state");
    const clip1 = await clipboard(page);
    const opener1 = await claude.evaluate(() => window.opener === null);
    check("G1. Connect Claude copies the address while the page has focus, then opens Claude's Connectors page with no link back", clip1 === ADDRESS && state1 === "copied" && claude.url() === CONNECTORS && opener1, { clip1, state1, opener1 });
    await claude.close();
    await shot(page, "g01-copied.png");
    await resetClipboard(page);
    popup = ctx.waitForEvent("page");
    await page.getByTestId("use-in-claude-open").click();
    claude = await popup;
    await claude.waitForLoadState();
    await page.locator('[data-testid="use-in-claude-copy-state"][data-state="copied"]').waitFor({ timeout: 5000 }).catch(() => {});
    const state2 = await page.getByTestId("use-in-claude-copy-state").getAttribute("data-state");
    check("G2. Copy the address and open Claude in the connection steps does the same", (await clipboard(page)) === ADDRESS && state2 === "copied" && claude.url() === CONNECTORS, { state2 });
    await ctx.close();
  }
  // G3: copying refused everywhere: the address is selected for Ctrl+C and the page says so.
  {
    const { ctx, page } = await newVisitor(browser);
    await ctx.addInitScript(() => {
      navigator.clipboard.writeText = () => Promise.reject(new DOMException("Write permission denied.", "NotAllowedError"));
      document.execCommand = () => false;
    });
    await page.goto(`${ORIGIN}/`);
    await page.getByTestId("try-sample").click();
    await waitStep(page, "claude");
    const popup = ctx.waitForEvent("page");
    await page.getByTestId("proposal-primary").click();
    const claude = await popup;
    await page.locator('[data-testid="proposal-address-copy"][data-state="failed"]').waitFor();
    const msg = await page.getByTestId("proposal-address-copy").innerText();
    const sel = await page.evaluate(() => {
      const f = document.activeElement;
      return { id: f?.id, text: f && "value" in f ? f.value.slice(f.selectionStart, f.selectionEnd) : null };
    });
    check("G3. When copying isn't allowed, the address is selected in its box for Ctrl+C and the page says so (an alert)", sel.id === "use-in-claude-address" && sel.text === ADDRESS && /press Ctrl\+C \(Cmd\+C on a Mac\)/.test(msg) && (await page.getByTestId("proposal-address-copy").getAttribute("role")) === "alert" && claude.url() === CONNECTORS, { sel, msg });
    await page.bringToFront();
    await shot(page, "g02-manual-fallback.png");
    await ctx.close();
  }
  // G4: the browser blocks the new tab: a plain link is offered.
  {
    const { ctx, page } = await newVisitor(browser);
    await ctx.addInitScript(() => {
      window.open = () => null;
    });
    await page.goto(`${ORIGIN}/`);
    await page.getByTestId("try-sample").click();
    await waitStep(page, "claude");
    await page.getByTestId("proposal-primary").click();
    await page.getByTestId("proposal-open-link").waitFor();
    const link = page.getByTestId("proposal-open-link");
    check("G4. When the new tab is blocked, the address is still copied and a plain link opens Claude's Connectors page", (await clipboard(page)) === ADDRESS && (await link.getAttribute("href")) === CONNECTORS && (await link.getAttribute("target")) === "_blank" && /blocked the new tab/.test(await page.getByTestId("proposal-address-copy").innerText()));
    await ctx.close();
  }
}

const workspace = async (page) => JSON.parse(await ls(page, "stratovell-sample-workspace")).state;
const fromTestClient = async (page) => (await workspace(page)).recommendations.filter((r) => r.origin?.source === "test_client");

async function journeyH(browser) {
  const { ctx, page } = await sampleVisitor(browser);
  const A = await shareWithDraft(page, "Proposal opened from its review link");
  await page.goto(A.link);
  await headlineIs(page, "Proposal opened from its review link");
  await page.waitForTimeout(600);
  const at = await page.locator("#allocation-review").evaluate((el) => ({ top: Math.round(el.getBoundingClientRect().top), focused: document.activeElement === el, vh: window.innerHeight, y: Math.round(window.scrollY) }));
  const headline = await page.getByTestId("allocation-headline").evaluate((el) => Math.round(el.getBoundingClientRect().top));
  check("H1. Claude's review link opens on the draft itself: it is at the top of the view with focus, its headline is visible, no button press needed", at.focused && at.y > 0 && at.top >= -2 && at.top < at.vh / 3 && headline >= 0 && headline < at.vh, { ...at, headline });
  await shot(page, "h01-review-link-lands-on-draft.png");
  check("H2. Opening the link adds and approves nothing: Add is still the advisor's action", (await fromTestClient(page)).length === 0 && (await addEnabled(page)) && (await step(page)) === "review");
  // A later focus check keeps the draft and doesn't move the page again.
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await page.waitForTimeout(1200);
  check("H3. A later focus check doesn't move the page again", (await page.evaluate(() => Math.round(window.scrollY))) === 0 && (await shownTitles(page)).length === 1);
  await page.getByTestId("allocation-add").first().click();
  await waitStep(page, "approve");
  const added = await fromTestClient(page);
  check("H4. Add puts the draft in the working draft, still unapproved", added.length > 0 && added.every((r) => !r.approvedByAdvisor));
  // Rounding: the strategy's weights as shown on Recommendations, beside the stored record.
  await page.goto(`${ORIGIN}/recommendations?view=draft`);
  const text = await page.getByTestId("rec-allocation-strategy").first().innerText();
  const stored = (await workspace(page)).recommendations.find((r) => r.allocationStrategy)?.allocationStrategy;
  const long = [...stored.currentWeights, ...stored.proposedWeights].filter((w) => String(w.pct).split(".")[1]?.length > 2).map((w) => w.pct);
  const shownPcts = text.match(/-?\d+(\.\d+)?%/g) ?? [];
  check("H5. Recommendations shows each weight to one decimal, while the stored weights keep full precision", long.length > 0 && shownPcts.length >= stored.currentWeights.length + stored.proposedWeights.length && shownPcts.every((p) => /^-?\d+\.\d%$/.test(p)) && /when proposed: /.test(text), { long: long.slice(0, 3), shown: shownPcts.slice(0, 6) });
  await page.getByTestId("rec-allocation-strategy").first().scrollIntoViewIfNeeded();
  await shot(page, "h02-rounded-weights.png");
  await ctx.close();
}

/** Holds the next share lookup: its answer is read from the server now and delivered only when released. */
async function holdNextLookup(page, title) {
  const h = { read: false, hadDraft: false };
  let release;
  const gate = new Promise((r) => (release = r));
  await page.route("**/api/connector", async (route) => {
    const req = route.request();
    if (h.read || req.method() !== "POST" || !(req.postData() ?? "").includes('"action":"draft"')) return route.fallback();
    h.read = true;
    // Node can't resolve *.localhost: the same request goes to the same server by address, with its headers.
    const res = await route.fetch({ url: req.url().replace(ORIGIN, RAW) });
    const body = await res.text();
    h.hadDraft = res.status() === 200 && body.includes(title);
    const how = await gate;
    if (how === "error") return route.abort("failed");
    return route.fulfill({ response: res, body });
  });
  h.release = release;
  return h;
}

async function journeyI(browser) {
  const { ctx, page } = await sampleVisitor(browser);
  const A = await shareWithDraft(page, "Proposal A (refresh in flight)");
  const B = await shareWithDraft(page, "Proposal B (refresh fails late)");
  // I1: the late answer succeeds.
  await page.goto(A.link);
  await headlineIs(page, "Proposal A (refresh in flight)");
  const ha = await holdNextLookup(page, "Proposal A (refresh in flight)");
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  for (let i = 0; i < 50 && !ha.read; i++) await page.waitForTimeout(100);
  await row(page, A.id).getByTestId("use-in-claude-stop").click();
  await page.locator('[data-testid="share-status"][data-state="stopped"]').waitFor({ timeout: 5000 });
  ha.release("deliver");
  await page.waitForTimeout(1500);
  check("I1. A refresh read before Stop sharing and answered after it doesn't bring the stopped draft back", ha.read && ha.hadDraft && (await shownTitles(page)).length === 0 && (await page.getByTestId("allocation-add").count()) === 0 && (await status(page)) === "stopped" && !(await tokenWorks(A.token)), { read: ha.read, hadDraft: ha.hadDraft, status: await status(page) });
  await shot(page, "i01-late-refresh-ignored.png", true);
  await page.unroute("**/api/connector");
  // I2: the late answer fails (the error path).
  await page.goto(B.link);
  await headlineIs(page, "Proposal B (refresh fails late)");
  const hb = await holdNextLookup(page, "Proposal B (refresh fails late)");
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  for (let i = 0; i < 50 && !hb.read; i++) await page.waitForTimeout(100);
  await page.getByTestId("proposal-start").scrollIntoViewIfNeeded();
  await row(page, B.id).getByTestId("use-in-claude-stop").click();
  await page.locator('[data-testid="share-status"][data-state="stopped"]').waitFor({ timeout: 5000 });
  hb.release("error");
  await page.waitForTimeout(1500);
  check("I2. A refresh that fails after Stop sharing leaves the page saying the share was stopped, with no draft", hb.read && (await shownTitles(page)).length === 0 && (await status(page)) === "stopped", { status: await status(page) });
  await ctx.close();
}

let browser;
(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  browser = await chromium.launch();
  const only = process.env.ONLY;
  if (!only || only === "G") await journeyG(browser);
  if (!only || only === "H") await journeyH(browser);
  if (!only || only === "I") await journeyI(browser);
  const file = path.join(OUT, "results.json");
  const all = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")).filter((r) => r.device !== DEVICE) : [];
  if (!only) fs.writeFileSync(file, JSON.stringify([...all, ...results], null, 1));
  const failed = results.filter((r) => !r.pass).length;
  console.log(`\n[${DEVICE}] ${results.length - failed} of ${results.length} checks passed`);
  await browser.close();
  process.exit(failed ? 1 : 0);
})().catch(async (e) => {
  console.error(e);
  await browser?.close();
  process.exit(2);
});
