import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createHash, randomBytes } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import type { ApprovedSnapshot } from "@/domain/types";
import { migrate, pgliteSql, schemaReady, type Sql } from "@/server/hosted/db";
import { CONNECTOR_MIGRATIONS, HOSTED_MIGRATIONS, MIGRATIONS } from "@/server/hosted/migrations";
import type { ConnectorDeps } from "@/server/connector/connector";
import { BONDS, EQUITY, load, portfolio, store, textOf, type M, approveAndShow } from "./support/allocationFixture";
import { chromium } from "./support/fakeChromium";
import { shareRevisionIn } from "./support/shareRevision";

vi.mock("puppeteer-core", async () => (await import("./support/fakeChromium")).puppeteerModule);
vi.mock("@/pdf/chromiumPath", async () => (await import("./support/fakeChromium")).chromiumPathModule);
// No browser globals: PGlite would take a `window` for a browser. The workspace store runs in memory.
vi.mock("zustand", async (orig) => ({ ...(await orig<typeof import("zustand")>()), create: (await import("./support/liveStore")).liveCreate }));

// #123 part 2, "Use in Claude": the remote MCP connector and its OAuth 2.1 flow, through the real handlers, real
// Postgres semantics (PGlite) and the real allocation tools. Fictional holdings and a fictional brief only; no network,
// no model and no API key. The "Claude" here is this test calling the MCP endpoint the way Claude's connector does,
// with the deterministic scripted decision the test provider uses.

const HTTPS = "https://stratovell.test";
const LOCAL = "http://connector.localhost:3975";
const CLAUDE_CB = "https://claude.ai/api/mcp/auth_callback";
const LOOPBACK_CB = "http://127.0.0.1:47123/callback";
const RING = `k1:${Buffer.alloc(32, 7).toString("base64")}`;
const T0 = new Date("2026-12-01T12:00:00Z");
const PRIVATE_NOTE = "PRIVATE-DISCOVERY-NOTE-synthetic-connector-do-not-share";
const CLIENT_NAME = "Fictional Allocation Client";
const ACCOUNT_NAME = "Fictional Taxable Account";
const ADVISOR = { name: "Fictional Advisor Person", email: "fictional.advisor@example.invalid", firmName: "Fictional Firm LLC" };

let db: PGlite;
let sql: Sql;
let origin: string;
let env: Record<string, string | undefined>;
let clock: Date;

const envFor = (o: string, over: Record<string, string | undefined> = {}) => ({
  STRATOVELL_CONNECTOR: "1",
  STRATOVELL_PUBLIC_ORIGIN: o,
  DATABASE_URL: o === LOCAL ? "pglite:" : "postgres://synthetic@db.invalid/stratovell",
  STRATOVELL_CREDENTIAL_KEYS: RING,
  ...over,
});
const deps = (): ConnectorDeps => ({ env, now: () => clock, openSql: async () => sql });
const C = () => import("@/server/connector/connector");
const ownerKeyOf = () => randomBytes(32).toString("base64url");
const pkce = () => {
  const verifier = randomBytes(32).toString("base64url");
  return { verifier, challenge: createHash("sha256").update(verifier).digest("base64url") };
};
const count = async (table: string) => Number((await sql.query<{ n: number }>(`select count(*)::int as n from ${table}`)).rows[0].n);
const rowsText = async (table: string) => JSON.stringify((await sql.query(`select * from ${table}`)).rows);
const advance = (ms: number) => {
  clock = new Date(clock.getTime() + ms);
};

async function register(redirect = CLAUDE_CB, name = "Claude"): Promise<string> {
  const res = await (await C()).handleRegister(new Request(`${origin}/api/oauth/register`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ client_name: name, redirect_uris: [redirect] }) }), deps());
  expect(res.status, await res.clone().text()).toBe(201);
  return ((await res.json()) as { client_id: string }).client_id;
}
const authParams = (clientId: string, challenge: string, redirect = CLAUDE_CB, extra: Record<string, string> = {}) => ({
  response_type: "code",
  client_id: clientId,
  redirect_uri: redirect,
  state: "fictional-state-123",
  code_challenge: challenge,
  code_challenge_method: "S256",
  resource: `${origin}/api/mcp`,
  scope: "stratovell.allocation",
  ...extra,
});
async function check(params: Record<string, string>) {
  return (await C()).handleAuthorizeCheck(new Request(`${origin}/api/oauth/authorize?${new URLSearchParams(params)}`), deps());
}
/** What the consent page sends on Share: the minimum inputs and the full-workspace engagement, as the browser computes them. */
/** What the consent page sends on Share, as the browser builds it: masked with a fresh salt (Codex re-review of #125). */
async function consentBody(m: M) {
  const { copilotRequest } = await import("@/copilot/request");
  const { connectorInputs } = await import("@/copilot/connectorInputs");
  const { newShareSalt, shareEngagement } = await import("@/copilot/connectorMask");
  const request = copilotRequest(store(m), "");
  const salt = newShareSalt();
  return { inputs: connectorInputs(request.snapshot, { salt }), engagement: shareEngagement(request.context, salt, false), share_salt: salt };
}
/** A returned draft in this workspace's terms, as the review page maps it back before the advisor sees it. */
async function localDraft(m: M, key: string, grantId: string) {
  const o = (await owner("draft", key, grantId)).body as { result: Result; engagement: import("@/copilot/connectorMask").ShareEngagement };
  const { unmaskShareResult } = await import("@/copilot/connectorMask");
  const { copilotRequest } = await import("@/copilot/request");
  const mapped = unmaskShareResult(o.result, o.engagement, copilotRequest(store(m), "").snapshot);
  if (!mapped.ok) throw new Error(mapped.error);
  return mapped.result as Result;
}
async function decide(body: Record<string, unknown>, from = origin) {
  return (await C()).handleAuthorizeDecision(new Request(`${origin}/api/oauth/authorize`, { method: "POST", headers: { "content-type": "application/json", origin: from }, body: JSON.stringify(body) }), deps());
}
async function token(form: Record<string, string>) {
  return (await C()).handleToken(new Request(`${origin}/api/oauth/token`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(form).toString() }), deps());
}
type Tokens = { access_token: string; refresh_token: string; expires_in: number; token_type: string; scope: string };

/** Register, approve on the consent page and exchange the code: what Claude's connector does when the advisor connects. */
async function connect(m: M, o: { redirect?: string; owner?: string } = {}) {
  const redirect = o.redirect ?? CLAUDE_CB;
  const owner = o.owner ?? ownerKeyOf();
  const clientId = await register(redirect, redirect === CLAUDE_CB ? "Claude" : "Fictional MCP test client");
  const { verifier, challenge } = pkce();
  const approved = await decide({ ...authParams(clientId, challenge, redirect), decision: "approve", owner_key: owner, ...(await consentBody(m)) });
  expect(approved.status, await approved.clone().text()).toBe(200);
  const { redirect: back, grantId } = (await approved.json()) as { redirect: string; grantId: string };
  const u = new URL(back);
  expect(u.origin + u.pathname).toBe(redirect);
  expect(u.searchParams.get("state")).toBe("fictional-state-123");
  const res = await token({ grant_type: "authorization_code", code: u.searchParams.get("code")!, code_verifier: verifier, client_id: clientId, redirect_uri: redirect });
  expect(res.status, await res.clone().text()).toBe(200);
  return { clientId, owner, grantId, tokens: (await res.json()) as Tokens };
}

let rpcId = 0;
async function mcp(accessToken: string | null, method: string, params: Record<string, unknown> = {}) {
  const res = await (await C()).handleMcp(
    new Request(`${origin}/api/mcp`, { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream", ...(accessToken ? { authorization: `Bearer ${accessToken}` } : {}) }, body: JSON.stringify({ jsonrpc: "2.0", id: ++rpcId, method, params }) }),
    deps()
  );
  return { status: res.status, headers: res.headers, body: res.status === 200 ? ((await res.json()) as { result?: { content?: { text: string }[]; isError?: boolean; tools?: { name: string }[]; instructions?: string }; error?: { message: string } }) : null };
}
const call = (t: string, name: string, args: Record<string, unknown> = {}) => mcp(t, "tools/call", { name, arguments: args });
const textsOf = (r: Awaited<ReturnType<typeof mcp>>) => (r.body?.result?.content ?? []).map((c) => c.text);

/** Claude's side of the conversation: read the brief and the scope, then propose (the test provider's scripted rules). */
async function claudeProposes(t: string, decision?: (scope: Record<string, unknown>) => Record<string, unknown>) {
  const overview = await call(t, "get_portfolio_overview");
  expect(overview.body?.result?.isError, textsOf(overview).join()).toBe(false);
  const brief = (JSON.parse(textsOf(overview)[0]) as { client: { client_brief: object } }).client.client_brief;
  const scope = await call(t, "get_scope_overview");
  expect(scope.body?.result?.isError).toBe(false);
  const scopeData = JSON.parse(textsOf(scope)[0]) as Record<string, unknown>;
  const { scriptedAllocationDecision } = await import("@/copilot/testProvider");
  const share_revision = shareRevisionIn(textsOf(scope).join("\n"));
  const proposed = await call(t, "propose_allocation", { ...(decision ? decision(scopeData) : scriptedAllocationDecision(brief, scopeData)), share_revision });
  return { overview, scope, proposed };
}
async function owner(action: "list" | "draft" | "revoke", ownerKey: string, grantId?: string, from = origin) {
  const res = await (await C()).handleOwner(new Request(`${origin}/api/connector`, { method: "POST", headers: { "content-type": "application/json", origin: from }, body: JSON.stringify({ action, owner_key: ownerKey, ...(grantId ? { grant_id: grantId } : {}) }) }), deps());
  return { status: res.status, body: (await res.json()) as { shares?: import("@/server/connector/connector").ShareView[]; result?: Result | null; stopped?: boolean; error?: string } };
}
type Result = import("@/copilot/agent").CopilotResult & { allocation?: import("@/copilot/tools").AllocationRunView & { addable: boolean } };

async function fictional() {
  const m = await load();
  portfolio(m, "cash_and_caution", (s) => s.setClient({ advisorDiscoveryNotes: PRIVATE_NOTE }));
  m.useAtlasStore.setState({ advisor: { ...store(m).advisor, ...ADVISOR } });
  return m;
}
const holdingsOf = (m: M) => JSON.stringify(store(m).holdings);

async function pdf(body: object) {
  const { POST } = await import("@/app/api/proposals/[id]/generate-pdf/route");
  chromium.reset();
  const res = await POST(new Request(`${origin}/api/proposals/p1/generate-pdf?variant=final`, { method: "POST", body: JSON.stringify({ ...body, timeZone: "UTC" }) }), { params: Promise.resolve({ id: "p1" }) });
  const refusal = res.status === 200 ? null : ((await res.json()) as { failing?: string[]; error?: string });
  const failing = refusal ? (refusal.failing ?? [refusal.error ?? "refused"]) : [];
  return { status: res.status, failing, html: chromium.html.join(""), bytes: res.status === 200 ? new Uint8Array(await res.arrayBuffer()) : null };
}

beforeEach(async () => {
  vi.resetModules();
  chromium.reset();
  db = new PGlite();
  sql = pgliteSql(db as never);
  await migrate(sql);
  origin = HTTPS;
  env = envFor(HTTPS);
  clock = T0;
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(T0);
});
afterEach(async () => {
  vi.useRealTimers();
  await db.close();
});

describe("availability fails closed", () => {
  it("off unless switched on with https (or a local *.localhost check), Postgres (PGlite only locally) and credential keys", async () => {
    const { connectorReadiness } = await import("@/server/connector/config");
    expect(connectorReadiness(envFor(HTTPS)).ok).toBe(true);
    expect(connectorReadiness(envFor(LOCAL)).ok).toBe(true);
    for (const [why, over] of [
      ["switched off", { STRATOVELL_CONNECTOR: undefined }],
      ["http on a public host", { STRATOVELL_PUBLIC_ORIGIN: "http://stratovell.test" }],
      ["PGlite on a public origin", { DATABASE_URL: "pglite:" }],
      ["no credential keys", { STRATOVELL_CREDENTIAL_KEYS: undefined }],
      ["a malformed key ring", { STRATOVELL_CREDENTIAL_KEYS: "nonsense" }],
    ] as const)
      expect(connectorReadiness({ ...envFor(HTTPS), ...over }).ok, why).toBe(false);
    expect(connectorReadiness({ ...envFor(LOCAL), VERCEL: "1" }).ok, "a localhost origin on Vercel").toBe(false);

    const c = await C();
    env = envFor(HTTPS, { STRATOVELL_CONNECTOR: undefined });
    expect(await (await c.handleConnectorStatus(null, deps())).json()).toMatchObject({ available: false, mcpUrl: null });
    expect((await c.handleAuthServerMetadata(null, deps())).status).toBe(503);
    expect((await mcp("x".repeat(43), "tools/list")).status).toBe(503);
    env = envFor(HTTPS);
    expect(await (await c.handleConnectorStatus(null, deps())).json()).toEqual({ available: true, mcpUrl: `${HTTPS}/api/mcp`, grantHours: 24 });
  });

  it("each feature checks only its own migrations: a database without the connector's keeps the API-key path ready and the connector off", async () => {
    expect(HOSTED_MIGRATIONS).toEqual(["0001_hosted_claude"]);
    expect(CONNECTOR_MIGRATIONS).toEqual(["0001_hosted_claude", "0002_connector", "0003_share_revision", "0004_grant_origin"]);
    expect(MIGRATIONS.map((m) => m.id)).toEqual(CONNECTOR_MIGRATIONS);
    await db.close();
    db = new PGlite();
    sql = pgliteSql(db as never);
    await sql.query("create table stratovell_schema_migrations (id text primary key, applied_at timestamptz not null default now())");
    for (const s of MIGRATIONS[0].statements) await sql.query(s);
    await sql.query("insert into stratovell_schema_migrations (id) values ('0001_hosted_claude')");
    expect(await schemaReady(sql)).toBe(true);
    expect(await schemaReady(sql, CONNECTOR_MIGRATIONS)).toBe(false);
    expect(await (await (await C()).handleConnectorStatus(null, deps())).json()).toMatchObject({ available: false });
    expect(await migrate(sql)).toEqual(["0002_connector", "0003_share_revision", "0004_grant_origin"]);
    expect(await (await (await C()).handleConnectorStatus(null, deps())).json()).toMatchObject({ available: true });
  });
});

describe("OAuth 2.1 metadata and client registration", () => {
  it("publishes RFC 8414 and RFC 9728 metadata: PKCE S256 only, public clients, one scope, the MCP endpoint as the resource", async () => {
    const c = await C();
    const as = (await (await c.handleAuthServerMetadata(null, deps())).json()) as Record<string, unknown>;
    expect(as).toMatchObject({
      issuer: HTTPS,
      authorization_endpoint: `${HTTPS}/oauth/authorize`,
      token_endpoint: `${HTTPS}/api/oauth/token`,
      registration_endpoint: `${HTTPS}/api/oauth/register`,
      revocation_endpoint: `${HTTPS}/api/oauth/revoke`,
      response_types_supported: ["code"],
      code_challenge_methods_supported: ["S256"],
      token_endpoint_auth_methods_supported: ["none"],
      scopes_supported: ["stratovell.allocation"],
    });
    const pr = (await (await c.handleProtectedResourceMetadata(null, deps())).json()) as Record<string, unknown>;
    expect(pr).toMatchObject({ resource: `${HTTPS}/api/mcp`, authorization_servers: [HTTPS] });
  });

  it("registers only Claude's callbacks on a public site; a loopback test client only on a local check", async () => {
    const c = await C();
    const reg = (uris: unknown) => c.handleRegister(new Request(`${origin}/api/oauth/register`, { method: "POST", body: JSON.stringify({ client_name: "x", redirect_uris: uris }) }), deps());
    expect((await reg([CLAUDE_CB])).status).toBe(201);
    expect((await reg(["https://claude.com/api/mcp/auth_callback"])).status).toBe(201);
    for (const bad of [["https://evil.example/callback"], [LOOPBACK_CB], ["https://claude.ai/api/mcp/auth_callback/../x"], [], "nope", [CLAUDE_CB, "https://evil.example/cb"]]) {
      const res = await reg(bad);
      expect(res.status, JSON.stringify(bad)).toBe(400);
      expect(await res.json()).toMatchObject({ error: expect.stringMatching(/invalid_redirect_uri|invalid_client_metadata/) });
    }
    origin = LOCAL;
    env = envFor(LOCAL);
    expect((await reg([LOOPBACK_CB])).status).toBe(201);
    expect((await reg(["http://127.0.0.1:1/cb#frag"])).status).toBe(400);
    expect((await reg(["https://evil.example/callback"])).status).toBe(400);
  });
});

describe("the consent page: checking a request creates nothing; only the advisor's explicit Share uploads", () => {
  it("checks the client, its registered return address, PKCE S256 and the resource, without writing anything", async () => {
    const id = await register();
    const { challenge } = pkce();
    const ok = await check(authParams(id, challenge));
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ client: { name: "Claude", claude: true, returnHost: "claude.ai" }, grantHours: 24 });
    for (const [why, params] of [
      ["unknown client", authParams("mcp_unknown", challenge)],
      ["unregistered return address", authParams(id, challenge, "https://claude.com/api/mcp/auth_callback")],
      ["plain PKCE", authParams(id, challenge, CLAUDE_CB, { code_challenge_method: "plain" })],
      ["no PKCE", (({ code_challenge: _c, ...rest }) => rest)(authParams(id, challenge))],
      ["another resource", authParams(id, challenge, CLAUDE_CB, { resource: "https://other.example/mcp" })],
    ] as const) {
      const res = await check(params as Record<string, string>);
      expect(res.status, why).toBe(400);
    }
    expect(await count("stratovell_connector_grants")).toBe(0);
    expect(await count("stratovell_connector_codes")).toBe(0);
    expect(await count("stratovell_connector_tokens")).toBe(0);
  });

  it("Don't share: back to Claude with access_denied and the state; nothing is stored", async () => {
    const m = await fictional();
    const id = await register();
    const { challenge } = pkce();
    const res = await decide({ ...authParams(id, challenge), decision: "deny", ...(await consentBody(m)) });
    expect(res.status).toBe(200);
    const back = new URL(((await res.json()) as { redirect: string }).redirect);
    expect(back.origin + back.pathname).toBe(CLAUDE_CB);
    expect(Object.fromEntries(back.searchParams)).toEqual({ state: "fictional-state-123", error: "access_denied" });
    expect(await count("stratovell_connector_grants")).toBe(0);
    expect(await count("stratovell_connector_codes")).toBe(0);
  });

  it("refuses a decision from another site, without an owner key, or with inputs from another engagement", async () => {
    const m = await fictional();
    const id = await register();
    const { challenge } = pkce();
    const body = await consentBody(m);
    expect((await decide({ ...authParams(id, challenge), decision: "approve", owner_key: ownerKeyOf(), ...body }, "https://evil.example")).status).toBe(403);
    expect((await decide({ ...authParams(id, challenge), decision: "approve", ...body })).status).toBe(400);
    expect((await decide({ ...authParams(id, challenge), decision: "approve", owner_key: "short", ...body })).status).toBe(400);
    const other = { ...body, engagement: { ...body.engagement, clientId: "cli_someone_else" } };
    const mismatch = await decide({ ...authParams(id, challenge), decision: "approve", owner_key: ownerKeyOf(), ...other });
    expect(mismatch.status).toBe(400);
    expect(await mismatch.json()).toMatchObject({ error: expect.stringMatching(/don't match/) });
    expect(await count("stratovell_connector_grants")).toBe(0);
  });

  it("Share: stores only the minimum inputs, sealed; names, private notes, advisor details and source documents never leave", async () => {
    const m = await fictional();
    const id = await register();
    const { challenge } = pkce();
    const body = await consentBody(m);
    // Even if the browser sent more than the preview (a full snapshot), the server keeps only the minimum.
    const { copilotRequest } = await import("@/copilot/request");
    const full = copilotRequest(store(m), "").snapshot;
    const res = await decide({ ...authParams(id, challenge), decision: "approve", owner_key: ownerKeyOf(), inputs: full, engagement: copilotRequest(store(m), "").context });
    expect(res.status, await res.clone().text()).toBe(200);
    const { grantId } = (await res.json()) as { grantId: string };
    const raw = await rowsText("stratovell_connector_grants");
    // Sealed at rest: not even the share's labels are readable in the table.
    for (const plain of ["Holding 1", "Fictional Equity Fund", PRIVATE_NOTE, CLIENT_NAME, ACCOUNT_NAME, ADVISOR.name, ADVISOR.email]) expect(raw, plain).not.toContain(plain);
    const { keyRingFrom, open } = await import("@/server/hosted/crypto");
    const g = (await sql.query<{ inputs: unknown }>("select inputs from stratovell_connector_grants where id = $1", [grantId])).rows[0];
    const sealed = typeof g.inputs === "string" ? JSON.parse(g.inputs) : g.inputs;
    const text = open(keyRingFrom(RING), sealed, `connector:${grantId}`, "inputs")!;
    // Even an unmasked upload keeps no names: holdings are labelled on the server too.
    expect(text).toContain("Holding 1");
    for (const never of ["Fictional Equity Fund", PRIVATE_NOTE, CLIENT_NAME, ACCOUNT_NAME, ADVISOR.name, ADVISOR.email, ADVISOR.firmName, "Fictional allocation-proposal fixture", "advisorDiscoveryNotes", "fileName\":\"fictional"]) expect(text, never).not.toContain(never);
    const stored = JSON.parse(text);
    const { connectorInputs } = await import("@/copilot/connectorInputs");
    expect(stored).toEqual(JSON.parse(JSON.stringify(connectorInputs(full))));
    expect(connectorInputs(body.inputs as never)).toEqual(body.inputs); // the server's re-check leaves a masked share as it is
    expect(stored.accounts.map((a: { name: string }) => a.name)).toEqual(["Account 1"]);
    // Sealed to this share: the same ciphertext under another share's id doesn't open.
    expect(open(keyRingFrom(RING), sealed, "connector:grant_other", "inputs")).toBeNull();
  });
});

describe("tokens: single-use PKCE codes, short-lived access, rotated refresh", () => {
  it("a code is single-use, bound to its client, return address and PKCE verifier, and expires after five minutes", async () => {
    const m = await fictional();
    const id = await register();
    const approve = async () => {
      const { verifier, challenge } = pkce();
      const res = await decide({ ...authParams(id, challenge), decision: "approve", owner_key: ownerKeyOf(), ...(await consentBody(m)) });
      return { verifier, code: new URL(((await res.json()) as { redirect: string }).redirect).searchParams.get("code")! };
    };
    const a = await approve();
    const wrong = await token({ grant_type: "authorization_code", code: a.code, code_verifier: pkce().verifier, client_id: id, redirect_uri: CLAUDE_CB });
    expect(wrong.status).toBe(400);
    expect(await wrong.json()).toMatchObject({ error: "invalid_grant" });
    // A failed attempt still uses the code up.
    expect((await token({ grant_type: "authorization_code", code: a.code, code_verifier: a.verifier, client_id: id, redirect_uri: CLAUDE_CB })).status).toBe(400);

    const b = await approve();
    expect((await token({ grant_type: "authorization_code", code: b.code, code_verifier: b.verifier, client_id: "mcp_other", redirect_uri: CLAUDE_CB })).status).toBe(400);
    const c = await approve();
    expect((await token({ grant_type: "authorization_code", code: c.code, code_verifier: c.verifier, client_id: id, redirect_uri: "https://claude.com/api/mcp/auth_callback" })).status).toBe(400);
    // Codex review of #125, finding 5 (RFC 6749 §4.1.3): client_id and redirect_uri are required, and a request
    // missing either is refused without using the code up.
    const f = await approve();
    const noClient = await token({ grant_type: "authorization_code", code: f.code, code_verifier: f.verifier, redirect_uri: CLAUDE_CB });
    expect(noClient.status).toBe(400);
    expect(await noClient.json()).toMatchObject({ error: "invalid_request" });
    expect((await token({ grant_type: "authorization_code", code: f.code, code_verifier: f.verifier, client_id: id })).status).toBe(400);
    expect((await token({ grant_type: "authorization_code", code: f.code, code_verifier: f.verifier, client_id: id, redirect_uri: CLAUDE_CB })).status).toBe(200);

    const d = await approve();
    const ok = await token({ grant_type: "authorization_code", code: d.code, code_verifier: d.verifier, client_id: id, redirect_uri: CLAUDE_CB });
    expect(ok.status).toBe(200);
    const t = (await ok.json()) as Tokens;
    expect(t).toMatchObject({ token_type: "Bearer", expires_in: 3600, scope: "stratovell.allocation" });
    expect((await token({ grant_type: "authorization_code", code: d.code, code_verifier: d.verifier, client_id: id, redirect_uri: CLAUDE_CB })).status, "reused").toBe(400);
    // Tokens are stored as hashes only.
    const raw = await rowsText("stratovell_connector_tokens");
    expect(raw).not.toContain(t.access_token);
    expect(raw).not.toContain(t.refresh_token);

    const e = await approve();
    advance(301_000);
    expect((await token({ grant_type: "authorization_code", code: e.code, code_verifier: e.verifier, client_id: id, redirect_uri: CLAUDE_CB })).status, "expired").toBe(400);
  });

  it("refresh tokens rotate: the old one stops working; the access token never outlives the share", async () => {
    const m = await fictional();
    const { clientId, tokens } = await connect(m);
    const r1 = await token({ grant_type: "refresh_token", refresh_token: tokens.refresh_token, client_id: clientId });
    expect(r1.status).toBe(200);
    const t2 = (await r1.json()) as Tokens;
    expect(t2.refresh_token).not.toBe(tokens.refresh_token);
    expect((await token({ grant_type: "refresh_token", refresh_token: tokens.refresh_token, client_id: clientId })).status).toBe(400);
    // Codex review of #125, finding 5: only the originating client may refresh, and another client can't use it up.
    expect((await token({ grant_type: "refresh_token", refresh_token: t2.refresh_token, client_id: "mcp_other" })).status).toBe(400);
    expect((await token({ grant_type: "refresh_token", refresh_token: t2.refresh_token })).status).toBe(400);
    expect((await token({ grant_type: "refresh_token", refresh_token: t2.refresh_token, client_id: clientId })).status).toBe(200);
  });

  it("near the end of a share, a refreshed access token expires with it", async () => {
    const m = await fictional();
    const { clientId, tokens } = await connect(m);
    advance(23.5 * 3_600_000);
    const late = await token({ grant_type: "refresh_token", refresh_token: tokens.refresh_token, client_id: clientId });
    expect(late.status).toBe(200);
    expect(((await late.json()) as Tokens).expires_in).toBe(1800);
    expect((await token({ grant_type: "client_credentials" })).status).toBe(400);
  });
});

describe("the MCP endpoint", () => {
  it("without a valid token: 401 with WWW-Authenticate naming the protected-resource metadata", async () => {
    for (const t of [null, "not-a-real-token-but-long-enough-1234567890"]) {
      const r = await mcp(t, "tools/list");
      expect(r.status).toBe(401);
      expect(r.headers.get("www-authenticate")).toMatch(new RegExp(`^Bearer resource_metadata="${HTTPS}/\\.well-known/oauth-protected-resource"`));
    }
  });

  it("initialize, ping and tools/list: the web path's allocation tools, with the task's instructions; notifications get 202", async () => {
    const m = await fictional();
    const { tokens } = await connect(m);
    const init = await mcp(tokens.access_token, "initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "0" } });
    expect(init.status).toBe(200);
    expect(init.body?.result).toMatchObject({ protocolVersion: "2025-06-18", serverInfo: { name: "stratovell" } });
    const { ALLOCATION_TASK_TEXT } = await import("@/copilot/agent");
    expect(init.body?.result?.instructions).toContain(ALLOCATION_TASK_TEXT);
    expect((await mcp(tokens.access_token, "ping")).body?.result).toEqual({});
    const { copilotToolsFor } = await import("@/copilot/tools");
    expect((await mcp(tokens.access_token, "tools/list")).body?.result?.tools?.map((t) => t.name)).toEqual(copilotToolsFor("allocation_proposal").map((t) => t.name));
    const { handleMcp } = await C();
    const note = await handleMcp(new Request(`${origin}/api/mcp`, { method: "POST", headers: { authorization: `Bearer ${tokens.access_token}` }, body: JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) }), deps());
    expect(note.status).toBe(202);
    expect((await mcp(tokens.access_token, "resources/list")).body?.error?.message).toMatch(/Method not found/);
  });

  it("the same checks as the web path: no decision before the brief and scope were read on an earlier call, and only one decision", async () => {
    const m = await fictional();
    const { tokens, grantId, owner: key } = await connect(m);
    const early = await call(tokens.access_token, "propose_allocation", { outcome: "maintain_current_mix", headline: "x", rationale: "x", client_basis: [], share_revision: 1 });
    expect(early.body?.result?.isError).toBe(true);
    const { proposed } = await claudeProposes(tokens.access_token);
    expect(proposed.body?.result?.isError, textsOf(proposed).join()).toBe(false);
    // Codex review of #125, finding 4: the chat's link opens this share's own proposal.
    expect(textsOf(proposed)[1]).toContain(`Saved for the advisor's review in Stratovell: https://stratovell.test/copilot?share=${grantId} (open it in the browser they shared from)`);
    const again = await call(tokens.access_token, "propose_allocation", { outcome: "maintain_current_mix", headline: "x", rationale: "x", client_basis: [], share_revision: 1 });
    expect(again.body?.result?.isError).toBe(true);
    // The first decision is the one kept.
    const draft = await localDraft(m, key, grantId);
    expect(draft.allocation?.outcome).toBe("propose");
  });

  it("what Claude receives never carries the client's or advisor's identity or the private notes", async () => {
    const m = await fictional();
    const { tokens } = await connect(m);
    const { overview, scope, proposed } = await claudeProposes(tokens.access_token);
    const seen = [overview, scope, proposed].flatMap(textsOf).join("\n");
    expect(seen).toContain("Holding 1");
    // Codex re-review of #125: no names and no Stratovell IDs, only share-scoped ones.
    for (const never of [PRIVATE_NOTE, CLIENT_NAME, ACCOUNT_NAME, ADVISOR.name, ADVISOR.email, ADVISOR.firmName, "Fictional Equity Fund", EQUITY, BONDS, "acc_alloc_taxable", store(m).client.id]) expect(seen, never).not.toContain(never);
  });

  it("an oversale is refused by the engines: a group selling more than the position holds isn't feasible and can't be added", async () => {
    const m = await fictional();
    const { tokens, grantId, owner: key } = await connect(m);
    const { proposed } = await claudeProposes(tokens.access_token, () => ({
      outcome: "propose_changes",
      headline: "Sell more equity than is held",
      rationale: "A fictional oversale, to check the engine refuses it.",
      client_basis: [{ question: "liquidity", supports: "Fictional." }],
      proposed_weights: [
        { asset_class: "equity", pct: 0 },
        { asset_class: "fixed_income", pct: 95 },
        { asset_class: "cash", pct: 5 },
      ],
      alternative: { summary: "Keep today's mix: a fictional alternative." },
      groups: [{ title: "Oversell the equity fund", rationale: "Fictional.", legs: [{ holding_id: EQUITY, change: "reduce", amount: 400_000 }, { holding_id: BONDS, change: "increase", amount: 400_000 }], evidence: ["client.objectives"] }],
    }));
    // The decision is recorded as Claude's judgment, but the group is not feasible and the engines' result is today's mix.
    expect(proposed.body?.result?.isError).toBe(false);
    const told = JSON.parse(textsOf(proposed)[0]) as { groups: { feasible: boolean; not_feasible_reason: string | null }[]; mix: { asset_class: string; result_pct: number }[] };
    expect(told.groups).toHaveLength(1);
    expect(told.groups[0]).toMatchObject({ feasible: false, not_feasible_reason: expect.any(String) });
    expect(told.mix.find((x) => x.asset_class === "equity")?.result_pct).toBe(70);
    const draft = await localDraft(m, key, grantId);
    const legs = draft.allocation!.groups.flatMap((g) => g.legIds);
    expect(draft.drafts.filter((d) => legs.includes(d.id) || d.relatedHoldingId === EQUITY)).toEqual([]);
  });

  it("caps a share at 30 tool calls", async () => {
    const m = await fictional();
    const { tokens } = await connect(m);
    for (let i = 0; i < 30; i++) expect((await call(tokens.access_token, "get_portfolio_overview")).body?.result?.isError).toBe(false);
    const over = await call(tokens.access_token, "get_portfolio_overview");
    expect(over.body?.result?.isError).toBe(true);
    expect(textsOf(over)[0]).toMatch(/limit of 30 tool calls/);
  });
});

describe("the advisor's shares: only the browser that shared sees, reads or stops them", () => {
  it("another browser can't list, read or stop a share; another share's token can't reach it; from another site is refused", async () => {
    const m = await fictional();
    const a = await connect(m);
    const b = await connect(m);
    await claudeProposes(a.tokens.access_token);
    const listA = await owner("list", a.owner);
    expect(listA.body.shares?.map((s) => s.id)).toEqual([a.grantId]);
    expect(listA.body.shares?.[0]).toMatchObject({ claude: true, hasDraft: true, clientName: "Claude" });
    expect((await owner("list", b.owner)).body.shares?.map((s) => s.id)).toEqual([b.grantId]);
    expect((await owner("draft", b.owner, a.grantId)).status).toBe(404);
    expect((await owner("revoke", b.owner, a.grantId)).body.stopped).toBe(false);
    expect((await owner("list", a.owner, undefined, "https://evil.example")).status).toBe(403);
    // B's token works on B's share only: B has no draft, and A's draft is untouched by B's calls.
    await call(b.tokens.access_token, "get_portfolio_overview");
    expect((await owner("draft", b.owner, b.grantId)).body.result).toBeNull();
    expect((await owner("draft", a.owner, a.grantId)).body.result?.allocation?.outcome).toBe("propose");
  });

  it("Stop sharing, revoking the refresh token, or the 24-hour expiry each end the share with its tokens and draft", async () => {
    const m = await fictional();
    const one = await connect(m);
    expect((await owner("revoke", one.owner, one.grantId)).body.stopped).toBe(true);
    expect((await mcp(one.tokens.access_token, "tools/list")).status).toBe(401);
    expect((await token({ grant_type: "refresh_token", refresh_token: one.tokens.refresh_token })).status).toBe(400);

    const two = await connect(m);
    const { handleRevoke } = await C();
    expect((await handleRevoke(new Request(`${origin}/api/oauth/revoke`, { method: "POST", body: new URLSearchParams({ token: two.tokens.refresh_token }).toString() }), deps())).status).toBe(200);
    expect((await mcp(two.tokens.access_token, "tools/list")).status).toBe(401);
    expect((await owner("list", two.owner)).body.shares).toEqual([]);

    const three = await connect(m);
    await claudeProposes(three.tokens.access_token);
    advance(24 * 3_600_000);
    expect((await mcp(three.tokens.access_token, "tools/list")).status).toBe(401);
    expect((await owner("list", three.owner)).body.shares).toEqual([]);
    expect(await count("stratovell_connector_grants")).toBe(0);
    expect(await count("stratovell_connector_tokens")).toBe(0);
  });
});

describe("the returned draft, end to end: review → explicit Add → approval → saved version → final PDF", () => {
  it("a draft returned via Claude's connector is labelled as returned via connector (model unverified), is added to the engagement it was shared from, and issues a final PDF; holdings never change", async () => {
    const m = await fictional();
    const original = holdingsOf(m);
    const { tokens, grantId, owner: key } = await connect(m);
    await claudeProposes(tokens.access_token);
    const r = await localDraft(m, key, grantId);
    // Codex review of #125, finding 5: a registered callback doesn't establish authorship: never "Claude's", never Anthropic's.
    expect(r).toMatchObject({ status: "completed", task: "allocation_proposal", provider: { name: "connector", actualModels: [] } });
    expect(r.answer).toMatch(/^\*\*Returned via connector · model unverified\.\*\*/);
    expect(r.provider?.promptVersion).toMatch(/\+connector-2026-12-12$/);
    const { originLabel, versionOrigins, versionOriginsText } = await import("@/engines/recommendationOrigin");
    expect(r.drafts.every((d) => d.origin?.kind === "connector" && !d.origin.models && !d.origin.source)).toBe(true);
    expect(originLabel(r.drafts[0])).toMatchObject({ label: "Returned via connector · model unverified", detail: expect.stringMatching(/can't verify which model wrote it/) });
    expect(r.allocation?.outcome).toBe("propose");
    expect(r.drafts.length).toBeGreaterThan(0);
    expect(r.drafts.every((d) => !d.approvedByAdvisor && !d.includeInPdf && d.status === "needs_review")).toBe(true);
    expect(store(m).recommendations).toEqual([]);

    const legs = r.allocation!.groups.flatMap((g) => g.legIds);
    const chosen = r.drafts.filter((d) => d.id === r.allocation!.strategyDraftId || legs.includes(d.id));
    const added = store(m).acceptAgentDrafts(chosen, r.context);
    expect(added, JSON.stringify(added)).toMatchObject({ ok: true });
    expect(store(m).recommendations.length).toBe(chosen.length);
    expect(holdingsOf(m)).toBe(original);

    approveAndShow(m, store(m).recommendations.map((x) => x.id));
    const v = store(m).approveVersion("Fictional approval of the mix returned from Claude.");
    if (!v.ok) throw new Error(v.failing.join("; "));
    expect(store(m).snapshots.map((s: ApprovedSnapshot) => s.id)).toEqual([v.snapshot.id]);
    // The saved version keeps where its actions came from, distinct from Claude's and from examples.
    expect(versionOrigins(v.snapshot)).toMatchObject({ connector: chosen.length, claude: 0, example: 0 });
    expect(versionOriginsText(versionOrigins(v.snapshot))).toBe(`${chosen.length} drafts returned via connector (model unverified)`);
    const final = await pdf({ snapshot: JSON.parse(JSON.stringify(v.snapshot)) });
    expect(final.status, JSON.stringify(final.failing)).toBe(200);
    expect(textOf(final.html)).toContain(v.snapshot.fingerprint);
    expect(new TextDecoder().decode(final.bytes!.slice(0, 5))).toBe("%PDF-");
    expect(holdingsOf(m)).toBe(original);
  });

  it("a draft for an engagement that changed after sharing is refused when added", async () => {
    const m = await fictional();
    const { tokens, grantId, owner: key } = await connect(m);
    await claudeProposes(tokens.access_token);
    const r = await localDraft(m, key, grantId);
    m.useAtlasStore.setState({ holdings: store(m).holdings.map((h) => (h.id === BONDS ? { ...h, nativeMarketValue: 126_000 } : h)) });
    const refused = store(m).acceptAgentDrafts(r.drafts, r.context);
    expect(refused.ok).toBe(false);
    expect(store(m).recommendations).toEqual([]);
  });

  it("a draft returned to a client that isn't Claude (a local loopback check) is labelled a test example, never Claude's", async () => {
    origin = LOCAL;
    env = envFor(LOCAL);
    const m = await fictional();
    const { tokens, grantId, owner: key } = await connect(m, { redirect: LOOPBACK_CB });
    const listed = (await owner("list", key)).body.shares![0];
    expect(listed).toMatchObject({ claude: false, clientName: "Fictional MCP test client" });
    await claudeProposes(tokens.access_token);
    const r = await localDraft(m, key, grantId);
    expect(r.mode).toBe("test");
    expect(r.answer).toMatch(/Test client example \(not Claude\)/);
    expect(r.provider?.name).toBe("test_client");
    expect(r.drafts.every((d) => d.origin?.kind === "example" && d.origin.source === "test_client")).toBe(true);
    const { originLabel, exampleKind } = await import("@/engines/recommendationOrigin");
    expect(originLabel(r.drafts[0]).label).toBe("Test client example (not Claude)");
    expect(exampleKind(r.drafts[0])).toBe("test"); // kept with the test examples, never approved in bulk
  });
});
