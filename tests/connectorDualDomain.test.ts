import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createHash, randomBytes } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { migrate, pgSql, pgliteSql, type Sql } from "@/server/hosted/db";
import type { ConnectorDeps } from "@/server/connector/connector";
import { load, portfolio, store, type M } from "./support/allocationFixture";

vi.mock("zustand", async (orig) => ({ ...(await orig<typeof import("zustand")>()), create: (await import("./support/liveStore")).liveCreate }));

// Dual-domain migration (owner's Option A, 23 Dec; docs/roadmap/DUAL_DOMAIN_CONNECTOR.md). One connector, two
// allowlisted addresses on one database. A connection belongs to the address its share was approved at: its codes,
// tokens, refreshes, revocations, owner actions and review link work there and nowhere else. The released code
// (eadc000) can never use a credential issued at the new address. Real handlers; PGlite always, and a real Postgres
// too when STRATOVELL_PG_TEST_URL names one. Fictional data only; no model, key or network.

const LEGACY = "https://atlas.test";
const NEW = "https://stratovell.test";
const CLAUDE_CB = "https://claude.ai/api/mcp/auth_callback";
const RING = `k1:${Buffer.alloc(32, 5).toString("base64")}`;
const T0 = new Date("2026-12-23T12:00:00Z");
const PG_URL = process.env.STRATOVELL_PG_TEST_URL;
const base = { STRATOVELL_CONNECTOR: "1", STRATOVELL_PUBLIC_ORIGIN: LEGACY, DATABASE_URL: "postgres://synthetic@db.invalid/stratovell", STRATOVELL_CREDENTIAL_KEYS: RING };
const DUAL = { ...base, STRATOVELL_PUBLIC_ORIGINS: `${NEW},${LEGACY}` };

let sql: Sql;
let env: Record<string, string | undefined> = DUAL;
const clock = T0;
const deps = (): ConnectorDeps => ({ env, now: () => clock, openSql: async () => sql });
const C = () => import("@/server/connector/connector");
const sha = (s: string) => createHash("sha256").update(s, "utf8").digest("hex");
const ownerKey = () => randomBytes(32).toString("base64url");
const hostOf = (o: string) => new URL(o).host;

/** A request to `at` as the browser or Claude sends it: the Host header names the address. */
function req(at: string, path: string, init: { method?: string; headers?: Record<string, string>; body?: string } = {}, host = hostOf(at)) {
  return new Request(`${at}${path}`, { method: init.method ?? "GET", headers: { host, ...(init.headers ?? {}) }, body: init.body });
}
const pkce = () => {
  const verifier = randomBytes(32).toString("base64url");
  return { verifier, challenge: createHash("sha256").update(verifier).digest("base64url") };
};

async function fictional() {
  const m = await load();
  portfolio(m, "cash_and_caution");
  return m;
}
async function shareBody(m: M) {
  const { copilotRequest } = await import("@/copilot/request");
  const { connectorShare } = await import("@/copilot/connectorInputs");
  const { newShareSalt, shareEngagement } = await import("@/copilot/connectorMask");
  const r = copilotRequest(store(m), "");
  const s = newShareSalt();
  return { inputs: connectorShare(r.snapshot, { salt: s }).inputs, engagement: shareEngagement(r.context, s, false), from_sample: false, share_salt: s };
}
async function register(at: string) {
  const res = await (await C()).handleRegister(req(at, "/api/oauth/register", { method: "POST", body: JSON.stringify({ client_name: "Claude", redirect_uris: [CLAUDE_CB] }) }), deps());
  expect(res.status, await res.clone().text()).toBe(201);
  return ((await res.json()) as { client_id: string }).client_id;
}
const params = (at: string, clientId: string, challenge: string, extra: Record<string, string> = {}) => ({
  response_type: "code",
  client_id: clientId,
  redirect_uri: CLAUDE_CB,
  state: "fictional-state",
  code_challenge: challenge,
  code_challenge_method: "S256",
  resource: `${at}/api/mcp`,
  scope: "stratovell.allocation",
  ...extra,
});
async function consent(at: string, m: M, o: { owner?: string; clientId?: string; from?: string; extra?: Record<string, string> } = {}) {
  const clientId = o.clientId ?? (await register(at));
  const { verifier, challenge } = pkce();
  const owner = o.owner ?? ownerKey();
  const res = await (await C()).handleAuthorizeDecision(
    req(at, "/api/oauth/authorize", { method: "POST", headers: { "content-type": "application/json", origin: o.from ?? at }, body: JSON.stringify({ ...params(at, clientId, challenge, o.extra), decision: "approve", owner_key: owner, ...(await shareBody(m)) }) }),
    deps()
  );
  const body = (await res.json()) as { redirect?: string; grantId?: string; error?: string };
  return { status: res.status, body, clientId, verifier, owner, code: body.redirect ? new URL(body.redirect).searchParams.get("code")! : "" };
}
async function token(at: string, form: Record<string, string>) {
  const res = await (await C()).handleToken(req(at, "/api/oauth/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(form).toString() }), deps());
  return { status: res.status, body: (await res.json()) as { access_token?: string; refresh_token?: string; error?: string } };
}
const exchange = (at: string, c: { code: string; verifier: string; clientId: string }) => token(at, { grant_type: "authorization_code", code: c.code, code_verifier: c.verifier, client_id: c.clientId, redirect_uri: CLAUDE_CB });
/** Register, consent and exchange at one address: what Claude's connector does there. */
async function connect(at: string, m: M, owner?: string) {
  const c = await consent(at, m, { owner });
  expect(c.status, JSON.stringify(c.body)).toBe(200);
  const t = await exchange(at, c);
  expect(t.status, JSON.stringify(t.body)).toBe(200);
  return { ...c, grantId: c.body.grantId!, access: t.body.access_token!, refresh: t.body.refresh_token! };
}
let rpcId = 0;
async function mcp(at: string, accessToken: string, method = "tools/list", p: Record<string, unknown> = {}, host?: string) {
  const res = await (await C()).handleMcp(req(at, "/api/mcp", { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${accessToken}` }, body: JSON.stringify({ jsonrpc: "2.0", id: ++rpcId, method, params: p }) }, host), deps());
  return { status: res.status, auth: res.headers.get("www-authenticate"), body: res.status === 200 ? ((await res.json()) as { result?: { content?: { text: string }[]; isError?: boolean; tools?: unknown[] } }) : null };
}
async function owner(at: string, action: string, key: string, extra: Record<string, unknown> = {}, from = at) {
  const res = await (await C()).handleOwner(req(at, "/api/connector", { method: "POST", headers: { "content-type": "application/json", origin: from }, body: JSON.stringify({ action, owner_key: key, ...extra }) }), deps());
  return { status: res.status, body: (await res.json()) as { shares?: { id: string }[]; stopped?: boolean; error?: string; result?: unknown } };
}
async function revoke(at: string, t: string) {
  return (await C()).handleRevoke(req(at, "/api/oauth/revoke", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ token: t }).toString() }), deps());
}
const grantRow = async (id: string) => (await sql.query<{ origin: string | null; owner_hash: string }>("select origin, owner_hash from stratovell_connector_grants where id = $1", [id])).rows[0];
const tokenHashes = async (grantId: string) => (await sql.query<{ token_hash: string; kind: string }>("select token_hash, kind from stratovell_connector_tokens where grant_id = $1", [grantId])).rows;

// The released code's credential lookups, verbatim from eadc000 (src/server/connector/connector.ts): it hashes every
// secret with plain SHA-256 and ignores the grants' origin column.
const released = {
  mcp: (t: string) => sql.query("select grant_id from stratovell_connector_tokens where token_hash = $1 and kind = 'access' and expires_at > $2", [sha(t), clock.toISOString()]),
  refresh: (t: string) =>
    sql.query(
      "select t.grant_id, g.client_id, g.expires_at from stratovell_connector_tokens t join stratovell_connector_grants g on g.id = t.grant_id where t.token_hash = $1 and t.kind = 'refresh' and t.expires_at > $2",
      [sha(t), clock.toISOString()]
    ),
  code: (c: string) => sql.query("select grant_id, client_id, redirect_uri, code_challenge, expires_at from stratovell_connector_codes where code_hash = $1", [sha(c)]),
  revoke: (t: string) => sql.query("select grant_id, kind from stratovell_connector_tokens where token_hash = $1", [sha(t)]),
  list: (key: string) => sql.query("select g.id from stratovell_connector_grants g join stratovell_connector_clients c on c.client_id = g.client_id where g.owner_hash = $1", [sha(key)]),
};

function cases() {
  it("each address describes itself: issuer, endpoints, resource and the 401 challenge name that address only", async () => {
    const c = await C();
    for (const at of [NEW, LEGACY]) {
      const as = (await (await c.handleAuthServerMetadata(req(at, "/.well-known/oauth-authorization-server"), deps())).json()) as Record<string, string>;
      expect(as.issuer).toBe(at);
      for (const k of ["authorization_endpoint", "token_endpoint", "registration_endpoint", "revocation_endpoint"]) expect(new URL(as[k]).origin, k).toBe(at);
      const pr = (await (await c.handleProtectedResourceMetadata(req(at, "/.well-known/oauth-protected-resource"), deps())).json()) as { resource: string; authorization_servers: string[] };
      expect(pr).toMatchObject({ resource: `${at}/api/mcp`, authorization_servers: [at] });
      expect(await (await c.handleConnectorStatus(req(at, "/api/connector"), deps())).json()).toMatchObject({ available: true, mcpUrl: `${at}/api/mcp` });
      const r = await mcp(at, "x".repeat(43));
      expect(r.status).toBe(401);
      expect(r.auth).toContain(`resource_metadata="${at}/.well-known/oauth-protected-resource"`);
    }
  });

  it("an unlisted Host is refused everywhere (421), and forwarded headers never choose the address", async () => {
    const c = await C();
    for (const host of ["evil.test", "stratovell.test.evil.test", "evil.test@stratovell.test", "stratovell.test/x", "STRATOVELL.TEST:444", ""]) {
      expect((await c.handleAuthServerMetadata(req(NEW, "/.well-known/oauth-authorization-server", {}, host), deps())).status, host).toBe(421);
      expect((await c.handleProtectedResourceMetadata(req(NEW, "/.well-known/oauth-protected-resource", {}, host), deps())).status, host).toBe(421);
      expect((await c.handleRegister(req(NEW, "/api/oauth/register", { method: "POST", body: JSON.stringify({ redirect_uris: [CLAUDE_CB] }) }, host), deps())).status, host).toBe(421);
      expect((await mcp(NEW, "x".repeat(43), "tools/list", {}, host)).status, host).toBe(421);
    }
    // Case and the default port are the same host.
    expect((await c.handleAuthServerMetadata(req(NEW, "/.well-known/oauth-authorization-server", {}, "Stratovell.Test:443"), deps())).status).toBe(200);
    // A forwarded host naming the other address is ignored: the request is for the Host it was routed by.
    const fwd = await c.handleAuthServerMetadata(new Request(`${LEGACY}/.well-known/oauth-authorization-server`, { headers: { host: hostOf(LEGACY), "x-forwarded-host": hostOf(NEW), forwarded: `host=${hostOf(NEW)}` } }), deps());
    expect(((await fwd.json()) as { issuer: string }).issuer).toBe(LEGACY);
  });

  it("a connection made at the new address works there, is recorded with its address, and its credentials are bound to it", async () => {
    const m = await fictional();
    const s = await connect(NEW, m);
    expect((await mcp(NEW, s.access)).body?.result?.tools?.length).toBeGreaterThan(0);
    expect(await grantRow(s.grantId)).toMatchObject({ origin: NEW, owner_hash: `o1:${sha(`${NEW}\n${s.owner}`)}` });
    const hashes = await tokenHashes(s.grantId);
    expect(hashes.find((h) => h.kind === "access")!.token_hash).toBe(`o1:${sha(`${NEW}\n${s.access}`)}`);
    expect(hashes.find((h) => h.kind === "refresh")!.token_hash).toBe(`o1:${sha(`${NEW}\n${s.refresh}`)}`);
    // The legacy address's shares are stored exactly as before: no origin, plain hashes.
    const l = await connect(LEGACY, m);
    expect(await grantRow(l.grantId)).toMatchObject({ origin: null, owner_hash: sha(l.owner) });
    expect((await tokenHashes(l.grantId)).map((h) => h.token_hash).sort()).toEqual([sha(l.access), sha(l.refresh)].sort());
  });

  it("an access token is valid only at its own address, in both directions", async () => {
    const m = await fictional();
    const n = await connect(NEW, m);
    const l = await connect(LEGACY, m);
    expect((await mcp(LEGACY, n.access)).status).toBe(401);
    expect((await mcp(NEW, l.access)).status).toBe(401);
    expect((await mcp(NEW, n.access)).status).toBe(200);
    expect((await mcp(LEGACY, l.access)).status).toBe(200);
  });

  it("a code is redeemable only at its own address, and a cross-address attempt doesn't consume it", async () => {
    const m = await fictional();
    const c = await consent(NEW, m);
    expect(c.status).toBe(200);
    expect(await exchange(LEGACY, c)).toMatchObject({ status: 400, body: { error: "invalid_grant" } });
    expect((await exchange(NEW, c)).status).toBe(200);
    expect(await exchange(NEW, c)).toMatchObject({ status: 400, body: { error: "invalid_grant" } }); // still single use
    const l = await consent(LEGACY, m);
    expect(await exchange(NEW, l)).toMatchObject({ status: 400, body: { error: "invalid_grant" } });
    expect((await exchange(LEGACY, l)).status).toBe(200);
  });

  it("a refresh token rotates only at its own address; at the other it is refused and not spent", async () => {
    const m = await fictional();
    const n = await connect(NEW, m);
    const refresh = (at: string, t: string, clientId: string) => token(at, { grant_type: "refresh_token", refresh_token: t, client_id: clientId });
    expect(await refresh(LEGACY, n.refresh, n.clientId)).toMatchObject({ status: 400, body: { error: "invalid_grant" } });
    const r = await refresh(NEW, n.refresh, n.clientId);
    expect(r.status).toBe(200);
    expect((await mcp(NEW, r.body.access_token!)).status).toBe(200);
    expect((await mcp(LEGACY, r.body.access_token!)).status).toBe(401);
    const l = await connect(LEGACY, m);
    expect(await refresh(NEW, l.refresh, l.clientId)).toMatchObject({ status: 400, body: { error: "invalid_grant" } });
    expect((await refresh(LEGACY, l.refresh, l.clientId)).status).toBe(200);
  });

  it("revocation at the other address changes nothing; at its own it ends the share", async () => {
    const m = await fictional();
    const n = await connect(NEW, m);
    expect((await revoke(LEGACY, n.refresh)).status).toBe(200);
    expect((await mcp(NEW, n.access)).status).toBe(200);
    expect(await grantRow(n.grantId)).toBeTruthy();
    expect((await revoke(NEW, n.refresh)).status).toBe(200);
    expect(await grantRow(n.grantId)).toBeUndefined();
    expect((await mcp(NEW, n.access)).status).toBe(401);
  });

  it("a resource naming the other address is refused on the consent page and on approval", async () => {
    const m = await fictional();
    const clientId = await register(NEW);
    const { challenge } = pkce();
    for (const resource of [`${LEGACY}/api/mcp`, LEGACY, "https://evil.test/api/mcp"]) {
      const check = await (await C()).handleAuthorizeCheck(req(NEW, `/api/oauth/authorize?${new URLSearchParams(params(NEW, clientId, challenge, { resource }))}`), deps());
      expect(check.status, resource).toBe(400);
      expect(((await check.json()) as { error: string }).error).toContain("another service");
      const c = await consent(NEW, m, { clientId, extra: { resource } });
      expect(c.status, resource).toBe(400);
    }
    expect(await sql.query("select 1 from stratovell_connector_grants")).toMatchObject({ rows: [] });
  });

  it("a client registered at one address isn't accepted at the other", async () => {
    const m = await fictional();
    const legacyClient = await register(LEGACY);
    const newClient = await register(NEW);
    expect(legacyClient).toMatch(/^mcp_[A-Za-z0-9_-]{24}$/); // the legacy id form is unchanged
    expect(newClient).not.toBe(legacyClient);
    const { challenge } = pkce();
    for (const [at, id] of [[NEW, legacyClient], [LEGACY, newClient]] as const) {
      const check = await (await C()).handleAuthorizeCheck(req(at, `/api/oauth/authorize?${new URLSearchParams(params(at, id, challenge))}`), deps());
      expect(check.status, at).toBe(400);
      expect((await consent(at, m, { clientId: id })).status, at).toBe(400);
    }
  });

  it("consent and the advisor's actions accept only the request's own address as Origin", async () => {
    const m = await fictional();
    for (const from of [LEGACY, "https://evil.test", "null"]) expect((await consent(NEW, m, { from })).status, from).toBe(403);
    const n = await connect(NEW, m);
    for (const action of ["list", "draft", "revoke", "update"]) {
      expect((await owner(NEW, action, n.owner, { grant_id: n.grantId }, LEGACY)).status, action).toBe(403);
      expect((await owner(NEW, action, n.owner, { grant_id: n.grantId }, "https://evil.test")).status, action).toBe(403);
    }
    expect((await mcp(NEW, n.access)).status).toBe(200);
  });

  it("a share belongs to its address: the other address can't list, read, update or stop it, even with the owner key", async () => {
    const m = await fictional();
    const key = ownerKey();
    const n = await connect(NEW, m, key);
    expect((await owner(NEW, "list", key)).body.shares!.map((s) => s.id)).toEqual([n.grantId]);
    expect((await owner(LEGACY, "list", key)).body.shares).toEqual([]);
    expect((await owner(LEGACY, "draft", key, { grant_id: n.grantId })).status).toBe(404);
    expect((await owner(LEGACY, "update", key, { grant_id: n.grantId, base_revision: 1, idempotency_key: "upd_0123456789abcdef", ...(await shareBody(m)) })).status).toBe(404);
    expect((await owner(LEGACY, "revoke", key, { grant_id: n.grantId })).body.stopped).toBe(false);
    expect(await grantRow(n.grantId)).toBeTruthy();
    // A legacy share is likewise invisible at the new address.
    const l = await connect(LEGACY, m, key);
    expect((await owner(NEW, "list", key)).body.shares!.map((s) => s.id)).toEqual([n.grantId]);
    expect((await owner(NEW, "revoke", key, { grant_id: l.grantId })).body.stopped).toBe(false);
    expect((await owner(LEGACY, "list", key)).body.shares!.map((s) => s.id)).toEqual([l.grantId]);
    expect((await owner(NEW, "revoke", key, { grant_id: n.grantId })).body.stopped).toBe(true);
  });

  it("the review link Claude is given names the share's own address", async () => {
    const m = await fictional();
    const n = await connect(NEW, m);
    const read = async (name: string) => mcp(NEW, n.access, "tools/call", { name, arguments: {} });
    const overview = await read("get_portfolio_overview");
    const scope = await read("get_scope_overview");
    const { shareRevisionIn } = await import("./support/shareRevision");
    const { scriptedAllocationDecision } = await import("@/copilot/testProvider");
    const texts = (r: Awaited<ReturnType<typeof read>>) => (r.body?.result?.content ?? []).map((x) => x.text);
    const brief = (JSON.parse(texts(overview)[0]) as { client: { client_brief: never } }).client.client_brief;
    const decided = await mcp(NEW, n.access, "tools/call", { name: "propose_allocation", arguments: { ...scriptedAllocationDecision(brief, JSON.parse(texts(scope)[0]) as never), share_revision: shareRevisionIn(texts(overview).join("\n")) } });
    expect(decided.body?.result?.isError, texts(decided).join("\n")).toBe(false);
    const note = texts(decided).join("\n");
    expect(note).toContain(`${NEW}/copilot?share=${n.grantId}`);
    expect(note).not.toContain(LEGACY);
  });

  it("rollback: the released code's lookups can't find, redeem, refresh, revoke or list anything issued at the new address", async () => {
    const m = await fictional();
    const key = ownerKey();
    const n = await connect(NEW, m, key);
    const unused = await consent(NEW, m, { owner: key });
    expect((await released.mcp(n.access)).rows).toEqual([]);
    expect((await released.refresh(n.refresh)).rows).toEqual([]);
    expect((await released.code(unused.code)).rows).toEqual([]);
    expect((await released.revoke(n.refresh)).rows).toEqual([]);
    expect((await released.list(key)).rows).toEqual([]);
    // The same lookups still find a legacy connection, so plugin 0.1.1 keeps working across a rollback.
    const l = await connect(LEGACY, m, key);
    const lu = await consent(LEGACY, m, { owner: key });
    expect((await released.mcp(l.access)).rows).toHaveLength(1);
    expect((await released.refresh(l.refresh)).rows).toHaveLength(1);
    expect((await released.code(lu.code)).rows).toHaveLength(1);
    expect((await released.list(key)).rows.map((r) => (r as { id: string }).id).sort()).toEqual([l.grantId, lu.body.grantId].sort());
  });

  it("rollback (Codex P1 on #182): no input to the released lookups, the issuing address put in front included, finds a new-address credential", async () => {
    const m = await fictional();
    const key = ownerKey();
    const n = await connect(NEW, m, key);
    const unused = await consent(NEW, m, { owner: key });
    // The released code hashes whatever string it is sent; these are the inputs that would reproduce an address-bound hash.
    for (const x of [`${NEW}\n${n.access}`, `${NEW}\n`]) expect((await released.mcp(x)).rows).toEqual([]);
    expect((await released.refresh(`${NEW}\n${n.refresh}`)).rows).toEqual([]);
    expect((await released.code(`${NEW}\n${unused.code}`)).rows).toEqual([]);
    expect((await released.revoke(`${NEW}\n${n.refresh}`)).rows).toEqual([]);
    expect((await released.list(`${NEW}\n${key}`)).rows).toEqual([]);
    // Stored in a form plain SHA-256 (64 lowercase hex) can never produce, whatever it is given.
    const stored = [
      (await grantRow(n.grantId)).owner_hash,
      ...(await tokenHashes(n.grantId)).map((t) => t.token_hash),
      ...(await sql.query<{ code_hash: string }>("select code_hash from stratovell_connector_codes where grant_id = $1", [unused.body.grantId])).rows.map((r) => r.code_hash),
    ];
    expect(stored).toHaveLength(4);
    for (const h of stored) expect(h).not.toMatch(/^[0-9a-f]{64}$/);
  });

  it("a new-address code sent to the legacy address with that address put in front is refused and stays redeemable at its own", async () => {
    const m = await fictional();
    const c = await consent(NEW, m);
    expect(await exchange(LEGACY, { ...c, code: `${NEW}\n${c.code}` })).toMatchObject({ status: 400, body: { error: "invalid_grant" } });
    expect(await token(LEGACY, { grant_type: "refresh_token", refresh_token: `${NEW}\n${c.code}`, client_id: c.clientId })).toMatchObject({ status: 400 });
    expect((await exchange(NEW, c)).status).toBe(200);
  });

  it("with the allowlist unset, everything is exactly as before: one address, plain hashes, no origin recorded", async () => {
    env = base;
    const m = await fictional();
    const c = await C();
    // Whatever the Host, the single configured origin answers (today's behavior).
    const as = (await (await c.handleAuthServerMetadata(req(LEGACY, "/.well-known/oauth-authorization-server", {}, "other.test"), deps())).json()) as { issuer: string };
    expect(as.issuer).toBe(LEGACY);
    const l = await connect(LEGACY, m);
    expect(await grantRow(l.grantId)).toMatchObject({ origin: null, owner_hash: sha(l.owner) });
    expect((await tokenHashes(l.grantId)).map((h) => h.token_hash).sort()).toEqual([sha(l.access), sha(l.refresh)].sort());
    expect((await released.mcp(l.access)).rows).toHaveLength(1);
    expect(await register(LEGACY)).toMatch(/^mcp_[A-Za-z0-9_-]{24}$/);
  });
}

describe("allowlist configuration fails closed", () => {
  it("accepts an exact, ordered allowlist that includes the legacy origin, and refuses anything else", async () => {
    const { connectorReadiness } = await import("@/server/connector/config");
    const ok = connectorReadiness(DUAL);
    expect(ok.ok && ok.config).toMatchObject({ origin: LEGACY, origins: [NEW, LEGACY] });
    const single = connectorReadiness(base);
    expect(single.ok && single.config).toMatchObject({ origin: LEGACY, origins: [LEGACY] });
    for (const list of [
      NEW, // without the legacy origin
      `${NEW},${LEGACY},${NEW}`, // duplicate
      `${NEW}/api,${LEGACY}`, // a path
      `https://*.test,${LEGACY}`, // a wildcard
      `http://stratovell.test,${LEGACY}`, // http on a public host
      `${NEW},${LEGACY},https://a.test,https://b.test,https://c.test`, // more than four
      `${NEW},,${LEGACY}`,
      `${NEW}?x=1,${LEGACY}`,
      `https://user@stratovell.test,${LEGACY}`,
      " ",
    ])
      expect(connectorReadiness({ ...base, STRATOVELL_PUBLIC_ORIGINS: list }).ok, list).toBe(false);
    expect(connectorReadiness({ ...base, STRATOVELL_PUBLIC_ORIGINS: ` ${NEW} , ${LEGACY}/ ` }).ok, "spaces and a bare trailing slash").toBe(true);
  });
});

describe("dual-domain connector on PGlite", () => {
  let db: PGlite;
  beforeEach(async () => {
    vi.resetModules();
    env = DUAL;
    db = new PGlite();
    sql = pgliteSql(db as never);
    await migrate(sql);
  });
  afterEach(async () => {
    await db.close();
  });
  cases();
});

describe.skipIf(!PG_URL)("dual-domain connector on a real Postgres", { timeout: 60_000 }, () => {
  let admin: Sql;
  let schema: string;
  beforeEach(async () => {
    vi.resetModules();
    env = DUAL;
    schema = `stratovell_test_${randomBytes(6).toString("hex")}`;
    admin = await pgSql(PG_URL!);
    await admin.query(`create schema ${schema}`);
    const scoped = new URL(PG_URL!);
    scoped.searchParams.set("options", `-c search_path=${schema}`);
    sql = await pgSql(scoped.toString());
    await migrate(sql);
    if ((await sql.query<{ s: string }>("select current_schema() as s")).rows[0]?.s !== schema) throw new Error("The test schema isn't the connection's search path; refusing to touch anything else.");
  });
  afterEach(async () => {
    await sql.end();
    await admin.query(`drop schema if exists ${schema} cascade`);
    await admin.end();
  });
  cases();
});
