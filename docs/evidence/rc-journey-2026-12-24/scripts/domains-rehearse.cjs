// Dual-domain rehearsal (scripted test client, not Claude; fictional sample household only).
// One connection per address, cross-address refusals, then the same probes against whichever code is running, so the
// one script checks the new code and, after a rollback to the released code, the old one.
//   node rehearse.cjs connect <origin> <tag>             load the sample on <origin>, consent, exchange; keeps the tokens in secret/
//   node rehearse.cjs probe <tag> <origin> <expect> [o]  MCP with <tag>'s access token at <origin>: expect ok|401 (challenge naming o)
//   node rehearse.cjs refresh <tag> <origin> <expect>    refresh <tag>'s token at <origin>: expect ok|invalid_grant (ok rotates)
//   node rehearse.cjs owner <tag> <origin> <count>       the advisor's browser at <origin> lists <count> shares
//   node rehearse.cjs meta <origin> <resourceOrigin>     metadata at <origin> names <resourceOrigin>
//   node rehearse.cjs host <origin> <host> <status>      a request for <host> on <origin>'s server gets <status>
// Tokens and owner keys stay in secret/ and are never printed. Results append to results.jsonl.
const fs = require("node:fs"), path = require("node:path"), crypto = require("node:crypto"), http = require("node:http");
const { chromium } = require("playwright");
const DIR = __dirname, SECRET = path.join(DIR, "secret");
fs.mkdirSync(SECRET, { recursive: true, mode: 0o700 });
const CB = "https://claude.ai/api/mcp/auth_callback";
const tagFile = (t) => path.join(SECRET, `${t}.json`);
const stateFile = (t) => path.join(SECRET, `${t}-browser.json`);
let failed = 0;
const check = (name, pass, detail = "") => {
  if (!pass) failed += 1;
  const line = { at: new Date().toISOString(), run: process.env.RUN ?? "", name, pass: !!pass, detail: String(detail).slice(0, 300) };
  fs.appendFileSync(path.join(DIR, "results.jsonl"), JSON.stringify(line) + "\n");
  console.log(`${pass ? "PASS" : "FAIL"}  ${name}${detail ? `: ${String(detail).slice(0, 200)}` : ""}`);
};

// A request to <origin>. A *.localhost origin is served on loopback with that Host header; any other is fetched as is.
function request(origin, p, { method = "GET", headers = {}, body, host } = {}) {
  const u = new URL(origin);
  if (!u.hostname.endsWith(".localhost")) {
    return fetch(origin + p, { method, headers: { ...headers, ...(host ? { host } : {}) }, body }).then(async (r) => ({ status: r.status, text: await r.text(), headers: Object.fromEntries(r.headers) }));
  }
  return new Promise((resolve, reject) => {
    const r = http.request({ host: "127.0.0.1", port: u.port, path: p, method, headers: { host: host ?? u.host, ...headers } }, (res) => {
      let text = "";
      res.setEncoding("utf8");
      res.on("data", (d) => (text += d));
      res.on("end", () => resolve({ status: res.statusCode, text, headers: res.headers }));
    });
    r.on("error", reject);
    if (body) r.write(body);
    r.end();
  });
}
const parse = (t) => { try { return JSON.parse(t); } catch { return null; } };
const form = (o) => ({ method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(o).toString() });
const mcp = (origin, token) => request(origin, "/api/mcp", { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream", authorization: `Bearer ${token}` }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }) });

async function connect(origin, tag) {
  const reg = await request(origin, "/api/oauth/register", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ client_name: "Fictional MCP test client (stands in for Claude)", redirect_uris: [CB] }) });
  const client = parse(reg.text)?.client_id;
  check(`${tag}: registration at ${origin}`, reg.status === 201 && !!client, `status ${reg.status}`);
  const verifier = crypto.randomBytes(32).toString("base64url");
  const challenge = crypto.createHash("sha256").update(verifier).digest("base64url");
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, ...(fs.existsSync(stateFile(tag)) ? { storageState: stateFile(tag) } : {}) });
  let landed = null;
  await ctx.route("https://claude.ai/**", (r) => { landed = r.request().url(); return r.fulfill({ status: 200, contentType: "text/html", body: "<p>Claude's callback (intercepted)</p>" }); });
  const page = await ctx.newPage();
  page.setDefaultTimeout(45_000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e.message).slice(0, 160)));
  await page.goto(origin + "/", { waitUntil: "networkidle" });
  if (await page.getByTestId("try-sample").count()) { await page.getByTestId("try-sample").click(); await page.waitForLoadState("networkidle"); await page.waitForTimeout(1500); }
  await page.goto(`${origin}/oauth/authorize?${new URLSearchParams({ response_type: "code", client_id: client, redirect_uri: CB, state: "rehearsal", code_challenge: challenge, code_challenge_method: "S256", resource: `${origin}/api/mcp` })}`, { waitUntil: "networkidle" });
  await page.getByTestId("connector-share").waitFor();
  const exact = (await page.getByTestId("connector-exact").textContent()) ?? "";
  check(`${tag}: consent at ${origin} shows the fictional sample, no client names or account numbers`, exact.length > 0 && !/Okafor|Daniel|Priya|4417|8823|5530/.test(exact), `${exact.length} chars`);
  await page.getByTestId("connector-share").click();
  await page.waitForURL((u) => u.href.startsWith(CB));
  const code = new URL(landed).searchParams.get("code");
  const tok = await request(origin, "/api/oauth/token", form({ grant_type: "authorization_code", code, code_verifier: verifier, client_id: client, redirect_uri: CB, resource: `${origin}/api/mcp` }));
  const t = parse(tok.text);
  check(`${tag}: code exchanged at ${origin}`, tok.status === 200 && !!t?.access_token && !!t?.refresh_token, `status ${tok.status}`);
  fs.writeFileSync(tagFile(tag), JSON.stringify({ origin, client, access: t?.access_token, refresh: t?.refresh_token, code, verifier }), { mode: 0o600 });
  check(`${tag}: no page errors`, errors.length === 0, errors.join(" | "));
  await ctx.storageState({ path: stateFile(tag) });
  await browser.close();
}

async function probe(tag, origin, expect, challengeOrigin = origin) {
  const s = JSON.parse(fs.readFileSync(tagFile(tag), "utf8"));
  const r = await mcp(origin, s.access);
  const tools = parse(r.text)?.result?.tools?.length ?? 0;
  const challenge = r.headers["www-authenticate"] ?? "";
  if (expect === "ok") check(`${tag} access token at ${origin}: accepted`, r.status === 200 && tools > 0, `status ${r.status}, ${tools} tools`);
  else check(`${tag} access token at ${origin}: refused 401, challenge names ${challengeOrigin}`, r.status === 401 && challenge.includes(`${challengeOrigin}/.well-known/oauth-protected-resource`), `status ${r.status}; ${challenge.slice(0, 120)}`);
}

async function refresh(tag, origin, expect) {
  const s = JSON.parse(fs.readFileSync(tagFile(tag), "utf8"));
  const r = await request(origin, "/api/oauth/token", form({ grant_type: "refresh_token", refresh_token: s.refresh, client_id: s.client, resource: `${origin}/api/mcp` }));
  const b = parse(r.text);
  if (expect === "ok") {
    check(`${tag} refresh token at ${origin}: rotated`, r.status === 200 && !!b?.access_token, `status ${r.status}`);
    if (b?.access_token) fs.writeFileSync(tagFile(tag), JSON.stringify({ ...s, access: b.access_token, refresh: b.refresh_token }), { mode: 0o600 });
  } else check(`${tag} refresh token at ${origin}: invalid_grant`, r.status === 400 && b?.error === "invalid_grant", `status ${r.status} ${b?.error ?? ""}`);
}

async function code(tag, origin) {
  // The code was redeemed once at connect: any later redemption anywhere is invalid_grant (and the old code never knew it).
  const s = JSON.parse(fs.readFileSync(tagFile(tag), "utf8"));
  const r = await request(origin, "/api/oauth/token", form({ grant_type: "authorization_code", code: s.code, code_verifier: s.verifier, client_id: s.client, redirect_uri: CB, resource: `${origin}/api/mcp` }));
  check(`${tag} authorization code replayed at ${origin}: invalid_grant`, r.status === 400 && parse(r.text)?.error === "invalid_grant", `status ${r.status}`);
}

async function owner(tag, origin, count) {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ storageState: stateFile(tag) });
  const page = await ctx.newPage();
  await page.goto(origin + "/", { waitUntil: "domcontentloaded" });
  const out = await page.evaluate(async () => {
    const key = localStorage.getItem("stratovell-connector-owner");
    const r = await fetch("/api/connector", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "list", owner_key: key }) });
    const b = await r.json().catch(() => null);
    return { status: r.status, n: Array.isArray(b?.grants) ? b.grants.length : Array.isArray(b?.shares) ? b.shares.length : -1, keys: b ? Object.keys(b) : [] };
  });
  if (count === "none") check(`${tag}: the advisor's browser at ${origin} can't list or stop its shares (refused, or none found)`, out.status === 403 || (out.status === 200 && out.n === 0), JSON.stringify(out));
  else check(`${tag}: the advisor's browser at ${origin} lists ${count} share(s)`, out.status === 200 && out.n === Number(count), JSON.stringify(out));
  await browser.close();
}

async function meta(origin, resourceOrigin) {
  const pr = parse((await request(origin, "/.well-known/oauth-protected-resource")).text);
  const as = parse((await request(origin, "/.well-known/oauth-authorization-server")).text);
  const st = parse((await request(origin, "/api/connector")).text);
  check(`metadata at ${origin} names ${resourceOrigin}`, pr?.resource === `${resourceOrigin}/api/mcp` && pr?.authorization_servers?.[0] === resourceOrigin && as?.issuer === resourceOrigin && as?.token_endpoint === `${resourceOrigin}/api/oauth/token` && st?.mcpUrl === `${resourceOrigin}/api/mcp`, JSON.stringify({ resource: pr?.resource, issuer: as?.issuer, mcpUrl: st?.mcpUrl }));
}

async function host(origin, h, status) {
  const r = await request(origin, "/.well-known/oauth-protected-resource", { host: h });
  check(`a request for host "${h}" on ${origin}'s server: ${status}`, r.status === Number(status), `status ${r.status}`);
}


// Codex P1 on #182: the issuing address and a newline put in front of a secret. Code that looks every secret up by its
// plain SHA-256 (the released code) must still never find a credential issued at another address.
async function xrefresh(tag, issued, origin) {
  const s = JSON.parse(fs.readFileSync(tagFile(tag), "utf8"));
  const r = await request(origin, "/api/oauth/token", form({ grant_type: "refresh_token", refresh_token: `${issued}\n${s.refresh}`, client_id: s.client, resource: `${origin}/api/mcp` }));
  const b = parse(r.text);
  check(`${tag} refresh token with "${issued}\\n" in front, at ${origin}: invalid_grant`, r.status === 400 && b?.error === "invalid_grant", `status ${r.status} ${b?.error ?? (b?.access_token ? "TOKENS ISSUED" : "")}`);
}
async function xowner(tag, issued, origin) {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ storageState: stateFile(tag) });
  const page = await ctx.newPage();
  // The key is read on its own address, then used, transformed, from a page on <origin>.
  await page.goto(issued + "/", { waitUntil: "domcontentloaded" });
  const key = await page.evaluate(() => localStorage.getItem("stratovell-connector-owner"));
  await page.goto(origin + "/", { waitUntil: "domcontentloaded" });
  const out = await page.evaluate(async (k) => {
    const r = await fetch("/api/connector", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "list", owner_key: k }) });
    const b = await r.json().catch(() => null);
    return { status: r.status, n: Array.isArray(b?.grants) ? b.grants.length : Array.isArray(b?.shares) ? b.shares.length : -1 };
  }, `${issued}\n${key}`);
  check(`${tag}: its owner key with "${issued}\\n" in front lists nothing at ${origin}`, out.status === 403 || out.status === 400 || (out.status === 200 && out.n === 0), JSON.stringify(out));
  await browser.close();
}

(async () => {
  const [cmd, a, b, c, d] = process.argv.slice(2);
  const run = { connect: () => connect(a, b), probe: () => probe(a, b, c, d), refresh: () => refresh(a, b, c), code: () => code(a, b), owner: () => owner(a, b, c), meta: () => meta(a, b), host: () => host(a, b, c), xrefresh: () => xrefresh(a, b, c), xowner: () => xowner(a, b, c) }[cmd];
  if (!run) throw new Error("usage: see the header");
  await run();
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(String(e.message ?? e).split("\n")[0]); process.exit(2); });
