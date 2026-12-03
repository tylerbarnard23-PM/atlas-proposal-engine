// Codex review of #125 (c4a4964): cloud browser checks, desktop and phone. The built app on an isolated *.localhost
// origin with PGlite, hosted mode with the isolated test provider, and Use in Claude switched on for this local check
// only. Claude isn't reachable from the container, so a scripted MCP test client stands in for it: it registers a
// loopback return address (accepted only on a local check) and is labelled a test client everywhere. Claude's
// Connectors page is intercepted. Fictional data only.
// Usage: node evidence-run.cjs <outDir>  (outDir holds workspace.json: a returning advisor's fictional engagement)
const { chromium, devices } = require("playwright");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const OUT = process.argv[2];
const ORIGIN = "http://connector.localhost:3976";
const RAW = "http://127.0.0.1:3976";
const LOOPBACK_CB = "http://127.0.0.1:47999/callback";
const CONNECTORS = "https://claude.ai/customize/connectors";
const OWN = fs.readFileSync(path.join(OUT, "workspace.json"), "utf8");
const OWN_NAME = JSON.parse(OWN).state.client.fullName;
const Q = "Which holdings have the most concentration risk?";
const results = [];
const check = (name, pass, detail = "") => {
  results.push({ name, pass: !!pass, detail: typeof detail === "string" ? detail : JSON.stringify(detail) });
  console.log(`${pass ? "PASS" : "FAIL"}  ${name}${detail ? `: ${typeof detail === "string" ? detail : JSON.stringify(detail)}` : ""}`);
};
const inFirstScreen = async (page, testId) => {
  const box = await page.getByTestId(testId).first().boundingBox();
  const vp = page.viewportSize();
  return !!box && box.y >= 0 && box.y + box.height <= vp.height;
};
const ls = (page, key) => page.evaluate((k) => localStorage.getItem(k), key);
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
  return { status: r.status, body, text };
};
let rpc = 0;
const call = async (token, name, args = {}) => {
  const r = await api("/api/mcp", { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, body: JSON.stringify({ jsonrpc: "2.0", id: ++rpc, method: "tools/call", params: { name, arguments: args } }) });
  return { isError: r.body?.result?.isError, texts: (r.body?.result?.content ?? []).map((c) => c.text) };
};

// The test provider's fixed rules (src/copilot/testProvider.ts scriptedAllocationDecision), not analysis.
const r2 = (n) => Math.round(n * 100) / 100;

/** The scripted allocation decision for a brief and a scope (the propose_allocation input). */
function scriptedAllocationDecision(brief, scope) {
  const answer = (label) => brief.answers?.find((a) => a.question === label);
  // The owner's materiality rule: these must be reviewed; other unknowns stay visibly unknown.
  const MATERIAL = ["Objectives", "Time horizon", "Willingness to accept losses", "Ability to absorb losses", "Liquidity needs"];
  const ask = (text, decides) => ({ outcome: "ask_question", headline: "A question before proposing a mix", rationale: "Information that would change the allocation decision is missing, unreviewed or conflicting, so no mix is proposed yet.", question: { text, decides } });
  if (brief.possible_conflicts?.length) return ask(`${brief.possible_conflicts[0]} Which should guide the allocation?`, "Whether the mix should take more or less risk, and by how much.");
  const missing = MATERIAL.find((l) => brief.not_discussed?.includes(l));
  if (missing) return ask(`Please discuss "${missing}" with the client and record it.`, "How much risk and how much cash the mix should carry.");
  if (brief.missing_details?.length) return ask(`${brief.missing_details[0]} Please record it.`, "How much cash to hold, and when.");
  const unreviewed = (brief.answers ?? []).find((a) => MATERIAL.includes(a.question) && a.status !== "reviewed_by_advisor");
  if (unreviewed) return ask(`Please review the recorded answer to "${unreviewed.question}" with the client.`, "Whether the recorded answer can guide the mix.");

  const ccy = scope.reporting_currency ?? "USD";
  const total = scope.totals?.current ?? 0;
  const amount = (c) => scope.allocation?.find((a) => a.asset_class === c)?.current ?? 0;
  const objectives = answer("Objectives")?.answer ?? "";
  const willingness = answer("Willingness to accept losses")?.answer ?? "";
  const liquidity = answer("Liquidity needs")?.answer ?? "";
  const m = liquidity.match(/^Planned withdrawal: ([A-Z]{3}) ([\d,]+(?:\.\d+)?), within 1 year/);
  const need = m && m[1] === ccy ? Number(m[2].replace(/,/g, "")) : 0;
  const cashNow = amount("cash");
  const raise = r2(Math.max(0, need - cashNow));
  const cautious = /^Primary: Preserve wealth/.test(objectives) && /^(Low|Moderate)$/.test(willingness);
  const equityAfterRaise = amount("equity") - raise;
  const shift = cautious && total > 0 && equityAfterRaise / total > 0.6 + 1e-9 ? r2(equityAfterRaise - 0.6 * total) : 0;
  const pctOf = (n) => Math.round((n / total) * 1000) / 10;
  const weights = (moves) => {
    const out = (scope.allocation ?? []).filter((a) => (a.current ?? 0) > 0.005 || moves[a.asset_class]).map((a) => ({ asset_class: a.asset_class, pct: pctOf((a.current ?? 0) + (moves[a.asset_class] ?? 0)) }));
    for (const c of Object.keys(moves)) if (!out.some((w) => w.asset_class === c)) out.push({ asset_class: c, pct: pctOf(moves[c]) });
    return out;
  };

  if (raise <= 0.005 && shift <= 0.005) {
    return {
      outcome: "maintain_current_mix",
      headline: "Keep the current mix",
      rationale: `Nothing in the reviewed brief calls for a change: no planned withdrawal needs more cash than the ${ccy} ${cashNow.toLocaleString("en-US")} held, and the stated risk tolerance accepts the current equity share. No trade is proposed.`,
      client_basis: [
        { question: "objectives", supports: "The stated objective is served by the current mix, so changing it isn't justified by the brief." },
        { question: "lossWillingness", supports: "The client's stated willingness to accept losses accepts the current equity share." },
        { question: "liquidity", supports: "No planned withdrawal needs more cash than the portfolio already holds." },
      ],
    };
  }

  const positions = (scope.positions ?? []).filter((p) => !p.proposed_only && (p.current ?? 0) > 0);
  const largest = (c, account) => positions.filter((p) => p.asset_class === c && (!account || p.account === account)).sort((a, b) => (b.current ?? 0) - (a.current ?? 0))[0];
  const equity = largest("equity");
  const bonds = equity ? largest("fixed_income", equity.account) : undefined;
  const groups = [];
  if (equity && raise > 0.005) groups.push({ title: "Raise cash from the existing equity fund", rationale: "Reduce the equity fund and keep the proceeds as cash in the same account, ready for the planned withdrawal.", legs: [{ holding_id: equity.holding_id, change: "reduce", amount: raise }] });
  if (equity && bonds && shift > 0.005) groups.push({ title: "Shift from equities into the existing bond fund", rationale: "Reduce the equity fund further and buy the existing core bond fund with the proceeds; the sale and the purchase form one funded group.", legs: [{ holding_id: equity.holding_id, change: "reduce", amount: shift }, { holding_id: bonds.holding_id, change: "increase", amount: shift }] });
  const proposed = weights({ equity: -(raise + shift), cash: raise, ...(shift > 0.005 ? { fixed_income: shift } : {}) });
  const eq = proposed.find((w) => w.asset_class === "equity")?.pct;
  const cash = proposed.find((w) => w.asset_class === "cash")?.pct;
  return {
    outcome: "propose_changes",
    headline: `Raise cash to ${cash}% and lower equities to ${eq}%`,
    rationale:
      "The withdrawal is due within a year, so the money for it is moved to cash now rather than left in equities that could fall before it is needed; a withdrawal later than that wouldn't by itself call for holding it in cash today." +
      (shift > 0.005 ? " Moving a further share from equities into bonds is a strategy judgment for the stated risk tolerance, not a figure the questionnaire dictates." : ""),
    client_basis: [
      { question: "liquidity", supports: "The planned withdrawal falls within a year, so holding its amount in cash avoids selling equities after a fall just before it is needed." },
      ...(shift > 0.005 ? [{ question: "lossWillingness", supports: "A moderate willingness to accept losses fits less equity than the portfolio holds today." }, { question: "objectives", supports: "Preserving wealth is the primary objective, which a smaller equity share supports." }] : []),
    ],
    proposed_weights: proposed,
    alternative:
      shift > 0.005
        ? { summary: "Raise cash only: it meets the withdrawal with less selling, but leaves more equity exposure than the stated risk tolerance suggests.", weights: weights({ equity: -raise, cash: raise }) }
        : { summary: "Keep today's mix: the withdrawal would then have to come from selling equities when it falls due." },
    groups,
  };
}

/** Claude's side, played by the test client: register, the advisor shares on the consent page, then the tool calls. */
async function shareAndPropose(page, { screenshot } = {}) {
  const reg = await api("/api/oauth/register", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ client_name: "Fictional MCP test client", redirect_uris: [LOOPBACK_CB] }) });
  const clientId = reg.body.client_id;
  const { verifier, challenge } = pkce();
  let landed = null;
  await page.route("http://127.0.0.1:47999/**", (route) => {
    landed = route.request().url();
    return route.fulfill({ status: 200, contentType: "text/html", body: "<p>Test client callback (stand-in for Claude)</p>" });
  });
  await page.goto(`${ORIGIN}/oauth/authorize?${new URLSearchParams({ response_type: "code", client_id: clientId, redirect_uri: LOOPBACK_CB, state: "fictional-state", code_challenge: challenge, code_challenge_method: "S256", resource: `${ORIGIN}/api/mcp` })}`);
  await page.getByTestId("connector-share").waitFor();
  const consent = { engagement: await page.getByTestId("connector-engagement").innerText(), accounts: await page.getByTestId("connector-preview-accounts").innerText() };
  if (screenshot) await page.screenshot({ path: path.join(OUT, screenshot), fullPage: true });
  await page.getByTestId("connector-share").click();
  await page.waitForURL((u) => u.host === "127.0.0.1:47999");
  await page.unroute("http://127.0.0.1:47999/**");
  const t = await api("/api/oauth/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "authorization_code", code: new URL(landed).searchParams.get("code"), code_verifier: verifier, client_id: clientId, redirect_uri: LOOPBACK_CB }).toString() });
  const token = t.body.access_token;
  const overview = await call(token, "get_portfolio_overview");
  const scope = await call(token, "get_scope_overview");
  const decision = await call(token, "propose_allocation", scriptedAllocationDecision(JSON.parse(overview.texts[0]).client.client_brief, JSON.parse(scope.texts[0])));
  const link = (decision.texts.join("\n").match(/http:\/\/connector\.localhost:3976\/copilot\?share=[\w-]+/) ?? [])[0];
  return { consent, token, decision, link, refresh: t.body.refresh_token, clientId };
}

let browser;
(async () => {
  browser = await chromium.launch();
  const desktop = { viewport: { width: 1360, height: 900 }, deviceScaleFactor: 2 };
  const phone = devices["iPhone 13"];
  const newCtx = async (opts, { seed, clipboard = true } = {}) => {
    const ctx = await browser.newContext(opts);
    if (clipboard) await ctx.grantPermissions(["clipboard-read", "clipboard-write"], { origin: ORIGIN });
    if (seed) await ctx.addInitScript((ws) => { if (!localStorage.getItem("atlas-proposal-engine") && !sessionStorage.getItem("seeded")) localStorage.setItem("atlas-proposal-engine", ws); sessionStorage.setItem("seeded", "1"); }, seed);
    await ctx.route("https://claude.ai/**", (route) => route.fulfill({ status: 200, contentType: "text/html", body: "<title>Connectors</title><p>Claude's Connectors page (intercepted in this test)</p>" }));
    const page = await ctx.newPage();
    page.setDefaultTimeout(30_000);
    return { ctx, page };
  };

  // 1. A new visitor, desktop and phone: the sample proposal → Claude setup → the specific proposal back for review.
  for (const [label, opts] of [["desktop", desktop], ["phone", phone]]) {
    const { ctx, page } = await newCtx(opts);
    await page.goto(`${ORIGIN}/`);
    await page.getByTestId("try-sample").click();
    await page.waitForURL(/\/pdf-preview$/);
    await page.getByTestId("sample-banner").waitFor();
    check(`${label}: Try a sample proposal opens the fictional proposal, with Try it in Claude on the banner`, await page.getByTestId("sample-use-in-claude").isVisible());
    await page.screenshot({ path: path.join(OUT, `d1-sample-proposal-${label}.png`) });
    await page.getByTestId("sample-use-in-claude").click();
    await page.getByTestId("use-in-claude-open").waitFor();
    check(`${label}: Claude setup leads with one action, in the first screen`, (await page.getByTestId("use-in-claude-open").innerText()).includes("Copy the address and open Claude") && (await inFirstScreen(page, "use-in-claude-open")));
    const popup = ctx.waitForEvent("page");
    await page.getByTestId("use-in-claude-open").click();
    const claude = await popup;
    await claude.waitForLoadState();
    await page.locator('[data-testid="use-in-claude-copy-state"][data-state="copied"]').waitFor();
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    check(`${label}: it opens Claude's Connectors page in a new tab and copies Stratovell's address`, claude.url() === CONNECTORS && copied === `${ORIGIN}/api/mcp`, { opened: claude.url(), copied });
    await claude.close();
    check(`${label}: the page says to leave the advanced OAuth fields empty (Stratovell registers Claude itself)`, /Leave Advanced settings \(OAuth Client ID and Secret\) empty: Stratovell registers Claude itself\./.test(await page.getByTestId("use-in-claude-steps").innerText()));
    await page.screenshot({ path: path.join(OUT, `d2-use-in-claude-${label}.png`), fullPage: true });

    const s = await shareAndPropose(page, { screenshot: `d3-consent-sample-${label}.png` });
    check(`${label}: consent names the fictional sample and lists only the accounts in the proposal's scope`, /The fictional sample household/.test(s.consent.engagement) && /^Only the accounts in this proposal's scope: Account 1 /.test(s.consent.accounts), s.consent.accounts.slice(0, 120));
    check(`${label}: the chat's reply carries this share's own review link`, !!s.link && s.decision.isError === false, s.link);
    await page.goto(s.link);
    await page.getByTestId("allocation-proposal").waitFor();
    const origin = await page.getByTestId("copilot-answer-origin").innerText();
    // The fresh sample has no recorded client objectives, so the honest outcome is a clarifying question.
    await page.locator('[data-testid="proposal-start"][data-step="answer"]').waitFor();
    check(`${label}: no warning when the link opened normally`, (await page.getByTestId("share-status").count()) === 0);
    check(`${label}: the link opens that proposal, labelled a test client example; its question leads, in the first screen`, /^Test client example \(not Claude\)/.test(origin) && (await page.getByTestId("proposal-primary").innerText()).includes("Answer the question") && (await inFirstScreen(page, "proposal-primary")), origin.slice(0, 60));
    await page.screenshot({ path: path.join(OUT, `d4-returned-proposal-${label}.png`) });
    const href = await page.getByTestId("proposal-primary").getAttribute("href");
    await page.getByTestId("proposal-primary").click();
    await page.waitForURL(/\/client-objectives#dq-/);
    check(`${label}: Answer the question opens Client objectives at that question`, /^\/client-objectives#dq-\w+$/.test(href) && (await ls(page, "atlas-proposal-engine")) === null, href);
    await ctx.close();
  }

  // 2. A returning advisor: a share from their own engagement comes back for review, Add and approval; a share made
  // from the sample reopens in the sample from a tab outside it; their engagement is never touched by the sample.
  {
    const { ctx, page } = await newCtx(desktop, { seed: OWN });
    await page.goto(`${ORIGIN}/use-in-claude`);
    const own = await shareAndPropose(page, { screenshot: "d5-consent-own.png" });
    check("returning advisor: consent names their own engagement and lists only its accounts in scope", own.consent.engagement.includes(OWN_NAME) && /^Only the accounts in this proposal's scope: Account 1 \(brokerage, USD\)\.$/.test(own.consent.accounts), own.consent.accounts);
    await page.goto(own.link);
    await page.getByTestId("allocation-proposal").waitFor();
    await page.locator('[data-testid="proposal-start"][data-step="review"]').waitFor();
    check("their link opens that proposal: Review proposal", (await page.getByTestId("allocation-group").count()) > 0);
    await page.getByTestId("allocation-add").first().click();
    await page.locator('[data-testid="proposal-start"][data-step="approve"]').waitFor();
    const added = JSON.parse(await ls(page, "atlas-proposal-engine")).state.recommendations;
    check("Add puts the drafts in the working draft, unapproved and labelled test client examples; Review and approve leads on", added.length > 0 && added.every((r) => !r.approvedByAdvisor && r.origin?.source === "test_client") && (await page.getByTestId("proposal-primary").getAttribute("href")).startsWith("/recommendations?view=draft&focus="), added.length);
    await page.screenshot({ path: path.join(OUT, "d6-own-added.png") });

    // From the sample, then back outside it. The engagement is read on pages that don't load the workspace store
    // (the introduction and the return page), so only the sample could have changed it in between.
    await page.goto(`${ORIGIN}/`);
    const before = await ls(page, "atlas-proposal-engine");
    await page.getByTestId("try-sample").click();
    await page.waitForURL(/\/pdf-preview$/);
    const s = await shareAndPropose(page);
    await page.goto(`${ORIGIN}/sample/return`);
    await page.getByTestId("sample-return-restore").waitFor();
    const afterSample = await ls(page, "atlas-proposal-engine");
    check("the advisor's own engagement is byte for byte the same after working in the sample", afterSample === before);
    await page.getByTestId("sample-return-restore").click();
    await page.waitForURL(/\/dashboard$/);
    await page.goto(s.link);
    await page.locator('[data-testid="share-status"][data-state="in_sample"]').waitFor();
    check("outside the sample, the sample's link says so and offers to open the sample, loading nothing", (await page.getByTestId("allocation-proposal").count()) === 0 && /prepared from the fictional sample/.test(await page.getByTestId("share-status").innerText()));
    await page.screenshot({ path: path.join(OUT, "d7-link-outside-sample.png") });
    await page.getByTestId("share-open-sample").click();
    await page.getByTestId("sample-open-confirm").waitFor();
    const beforeSecond = await ls(page, "atlas-proposal-engine");
    await page.getByTestId("sample-open-confirm").click();
    await page.getByTestId("allocation-proposal").waitFor();
    check("Open the sample brings the advisor back to that specific proposal", (await page.getByTestId("allocation-proposal").count()) === 1 && page.url() === s.link);
    await page.goto(`${ORIGIN}/sample/return`);
    await page.getByTestId("sample-return-restore").waitFor();
    check("and again after opening the sample's proposal from its link", (await ls(page, "atlas-proposal-engine")) === beforeSecond);
    await page.getByTestId("sample-return-restore").click();
    await page.waitForURL(/\/dashboard$/);

    // Two shares from this engagement: each link opens its own; a stopped share says so; a later change shows stale.
    const own2 = await shareAndPropose(page);
    await page.goto(`${ORIGIN}/use-in-claude`);
    await page.getByTestId("use-in-claude-share").nth(2).waitFor();
    const links = await page.getByTestId("use-in-claude-review").evaluateAll((as) => as.map((a) => a.getAttribute("href")));
    check("Use in Claude lists each share with its own Review proposal link", links.length === 3 && new Set(links).size === 3 && links.every((h) => /^\/copilot\?share=grant_/.test(h)), links);
    await page.screenshot({ path: path.join(OUT, "d8-shares.png"), fullPage: true });
    const row = page.locator(`[data-testid="use-in-claude-share"][data-share="${new URL(own.link).searchParams.get("share")}"]`);
    await row.getByTestId("use-in-claude-stop").click();
    await page.waitForFunction(() => document.querySelectorAll('[data-testid="use-in-claude-share"]').length === 2);
    await page.goto(own.link);
    await page.locator('[data-testid="share-status"][data-state="gone"]').waitFor();
    check("a stopped share's link says it was stopped or expired, and loads nothing", (await page.getByTestId("allocation-proposal").count()) === 0);
    await page.screenshot({ path: path.join(OUT, "d9-stopped-link.png") });
    check("its tokens stop working", (await call(own.token, "get_portfolio_overview")).texts.length === 0);
    await page.goto(own2.link);
    await page.getByTestId("allocation-proposal").waitFor();
    check("the other share's link still opens its own proposal", (await page.getByTestId("allocation-proposal").count()) === 1);
    await page.goto(`${ORIGIN}/client-profile`);
    await page.locator('div:has(> label:text-is("Preferred name")) input').fill("Fictional change after sharing");
    await page.waitForTimeout(300);
    await page.goto(own2.link);
    await page.locator('[data-testid="share-status"][data-state="stale"]').waitFor();
    check("after a change to the engagement, the link shows the proposal as stale: share again to continue", /changed after you shared it/.test(await page.getByTestId("share-status").innerText()));
    await ctx.close();
  }

  // 3. The visitor's question travels to Claude; and a browser that blocks copying gets the address selected.
  {
    const { ctx, page } = await newCtx(desktop, { clipboard: false });
    await page.goto(`${ORIGIN}/copilot?q=${encodeURIComponent(Q)}`);
    await page.waitForFunction(() => document.querySelector('[data-testid="proposal-primary"]')?.textContent?.includes("Continue in Claude"));
    await page.getByTestId("proposal-primary").click();
    await page.getByTestId("use-in-claude-prompt").waitFor();
    check("Continue in Claude carries the visitor's question into the prompt to copy into Claude", (await page.getByTestId("use-in-claude-prompt").innerText()).endsWith(`Also: ${Q}`));
    await page.evaluate(() => Object.defineProperty(navigator, "clipboard", { value: { writeText: () => Promise.reject(new Error("blocked")) }, configurable: true }));
    const popup = ctx.waitForEvent("page");
    await page.getByTestId("use-in-claude-open").click();
    await (await popup).close();
    await page.locator('[data-testid="use-in-claude-copy-state"][data-state="failed"]').waitFor();
    const selected = await page.evaluate(() => {
      const el = document.querySelector('[data-testid="use-in-claude-url"]');
      return document.activeElement === el && el.selectionStart === 0 && el.selectionEnd === el.value.length ? el.value : null;
    });
    check("when copying is blocked, Claude still opens and the address is selected for copying by hand", selected === `${ORIGIN}/api/mcp` && /didn't allow copying/.test(await page.getByTestId("use-in-claude-copy-state").innerText()), selected);
    await page.screenshot({ path: path.join(OUT, "d10-copy-fallback.png") });
    await ctx.close();
  }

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
