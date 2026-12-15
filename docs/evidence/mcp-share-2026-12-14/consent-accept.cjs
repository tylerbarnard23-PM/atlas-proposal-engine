// PR 5a acceptance: the consent page's "How holdings are named" choice, on desktop and phone, with the real connector
// and an isolated database. Fictional sample household only. usage: node mcp5a-accept.cjs <outDir> <desktop|phone>
const { chromium, devices } = require("playwright");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const OUT = process.argv[2];
const DEVICE = process.argv[3] === "phone" ? "phone" : "desktop";
const P = DEVICE === "phone" ? "p" : "d";
const ORIGIN = "http://connector.localhost:3976";
const RAW = "http://127.0.0.1:3976";
const CB = "http://127.0.0.1:47999/callback";
fs.mkdirSync(OUT, { recursive: true });
const results = [];
const check = (name, pass, detail = "") => {
  results.push({ device: DEVICE, name, pass: !!pass, detail: String(detail) });
  console.log(`${pass ? "PASS" : "FAIL"}  [${DEVICE}] ${name}${detail ? `: ${detail}` : ""}`);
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
  return (r.body?.result?.content ?? []).map((c) => c.text).join("\n");
};

(async () => {
  const browser = await chromium.launch();
  const opts = DEVICE === "phone" ? { ...devices["iPhone 13"] } : { viewport: { width: 1360, height: 900 }, deviceScaleFactor: 2 };
  const ctx = await browser.newContext(opts);
  await ctx.route("https://claude.ai/**", (route) => route.fulfill({ status: 200, contentType: "text/html", body: "<p>Claude (intercepted)</p>" }));
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.setDefaultTimeout(30_000);
  await page.goto(`${ORIGIN}/`);
  await page.getByTestId("try-sample").click();
  await page.getByTestId("proposal-start").waitFor(); console.log("sample step:", await page.getByTestId("proposal-start").getAttribute("data-step"));

  const reg = await api("/api/oauth/register", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ client_name: "Fictional MCP test client", redirect_uris: [CB] }) });
  const clientId = reg.body.client_id;
  const verifier = crypto.randomBytes(32).toString("base64url");
  const challenge = crypto.createHash("sha256").update(verifier).digest("base64url");
  let landed = null;
  await page.route("http://127.0.0.1:47999/**", (route) => {
    landed = route.request().url();
    return route.fulfill({ status: 200, contentType: "text/html", body: "<p>Test client callback</p>" });
  });
  await page.goto(`${ORIGIN}/oauth/authorize?${new URLSearchParams({ response_type: "code", client_id: clientId, redirect_uri: CB, state: "s", code_challenge: challenge, code_challenge_method: "S256", resource: `${ORIGIN}/api/mcp` })}`);
  await page.getByTestId("connector-share").waitFor();

  // 1. Unnamed by default.
  const mode = page.getByTestId("share-mode");
  await mode.scrollIntoViewIfNeeded();
  check("the choice is on the consent page", await mode.isVisible());
  check("unnamed is the default", await page.getByTestId("share-mode-private").isChecked());
  check("nothing named in the preview", (await page.getByTestId("connector-preview-named").count()) === 0);
  const holdingsLine = await page.getByTestId("connector-preview-holdings").innerText();
  check("holdings line says names stay here", holdingsLine.includes("Names and identifiers stay here."), holdingsLine.slice(-90));
  await mode.screenshot({ path: path.join(OUT, `${P}-1-default.png`) });

  // 2. Choosing to name: the list appears with nothing ticked, and says so.
  await page.getByTestId("share-mode-security_specific").check();
  await page.getByTestId("share-mode-holdings").waitFor();
  const count0 = await page.getByTestId("share-mode-count").innerText();
  check("nothing ticked: the share stays unnamed, said plainly", count0.startsWith("Tick the holdings to name."), count0);
  check("still nothing named in the preview", (await page.getByTestId("connector-preview-named").count()) === 0);
  await mode.screenshot({ path: path.join(OUT, `${P}-2-name-chosen.png`) });

  // 3. Tick Holding 1.
  const first = page.getByTestId("share-name-holding-1");
  const name1 = (await first.locator("xpath=ancestor::label").locator("span span").first().innerText()).trim();
  await first.check();
  await page.getByTestId("connector-preview-named").waitFor();
  const count1 = await page.getByTestId("share-mode-count").innerText();
  check("count reads 1 of N", /^1 of \d+ holdings named\.$/.test(count1), count1);
  const namedLine = await page.getByTestId("connector-preview-named").innerText();
  check("preview names exactly Holding 1", namedLine.endsWith(`Holding 1 as ${name1}`), namedLine);
  const exact = await page.getByTestId("connector-exact").textContent();
  check("the exact data records the mode", exact.includes('"mode": "security_specific"'));
  await mode.screenshot({ path: path.join(OUT, `${P}-3-one-named.png`) });
  const fits = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
  check("no sideways scroll", fits);
  const inside = await page.evaluate(() => {
    const card = document.querySelector('[data-testid="connector-consent"]').getBoundingClientRect();
    const box = document.querySelector('[data-testid="share-mode"]').getBoundingClientRect();
    return { ok: box.left >= card.left - 0.5 && box.right <= card.right + 0.5, box: [box.left, box.right], card: [card.left, card.right] };
  });
  check("the choice sits inside its card", inside.ok, JSON.stringify(inside));
  await page.screenshot({ path: path.join(OUT, `${P}-4-consent-full.png`), fullPage: true });

  const scopeNames = await page.locator('[data-testid="share-mode-holdings"] li label > span > span:first-child').allInnerTexts();
  check("the list shows every holding in scope", scopeNames.length > 1, `${scopeNames.length} holdings`);
  // 4. Share; the server keeps only the named holding's name.
  await page.getByTestId("connector-share").click();
  await page.waitForURL((u) => u.host === "127.0.0.1:47999");
  const tok = await api("/api/oauth/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "authorization_code", code: new URL(landed).searchParams.get("code"), code_verifier: verifier, client_id: clientId, redirect_uri: CB }).toString() });
  const token = tok.body.access_token;
  check("shared and connected", !!token);
  const scope = await call(token, "get_scope_overview");
  const overview = await call(token, "get_portfolio_overview");
  const all = scope + overview;
  check("Claude sees the named holding by name", all.includes(name1), name1);
  const leaked = scopeNames.map((n) => n.trim()).filter((n) => n !== name1 && n.length > 3 && all.includes(n));
  check("no other holding name reaches Claude", leaked.length === 0, leaked.join(", "));
  for (const id of ["cli_blackwell", "acc_brokerage_us", "h_aapl"]) check(`no Stratovell ID (${id})`, !all.includes(id));
  check("no page errors", errors.length === 0, errors.join(" | ").slice(0, 300));

  fs.writeFileSync(path.join(OUT, `results-${DEVICE}.json`), JSON.stringify(results, null, 1));
  await browser.close();
  const failed = results.filter((r) => !r.pass).length;
  console.log(`${DEVICE}: ${results.length - failed}/${results.length} passed`);
  process.exit(failed ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(2);
});
