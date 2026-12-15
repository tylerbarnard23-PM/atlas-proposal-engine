import { createHash, randomBytes } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { randomBytes as schemaBytes } from "node:crypto";
import { migrate, pgSql, pgliteSql, type Sql } from "@/server/hosted/db";
import type { ConnectorDeps, ShareView } from "@/server/connector/connector";
import { store, type M } from "./allocationFixture";

// Task 5: the real consent, token, owner and MCP handlers on an in-memory PGlite database, for tests that drive the
// browser's sharing code against the actual connector. Fictional data only; no model is called (the scripted test
// decision stands in for Claude).

export const ORIGIN = "https://stratovell.test";
const CLAUDE_CB = "https://claude.ai/api/mcp/auth_callback";
const RING = `k1:${Buffer.alloc(32, 3).toString("base64")}`;
const env = { STRATOVELL_CONNECTOR: "1", STRATOVELL_PUBLIC_ORIGIN: ORIGIN, DATABASE_URL: "postgres://synthetic@db.invalid/stratovell", STRATOVELL_CREDENTIAL_KEYS: RING };
const C = () => import("@/server/connector/connector");

export interface Harness {
  /** The in-memory database, or null on a real PostgreSQL (postgresHarness). */
  db: PGlite | null;
  sql: Sql;
  clock: { now: Date };
  deps: () => ConnectorDeps;
  /** A fetch that answers `/api/connector` with the real owner handler (what the browser's code calls). */
  fetch: (url: string, init?: RequestInit) => Promise<Response>;
  close: () => Promise<void>;
}

export async function harness(start: Date, on?: { sql: Sql; end: () => Promise<void> }): Promise<Harness> {
  const db = on ? null : new PGlite();
  const sql = on ? on.sql : pgliteSql(db as never);
  if (!on) await migrate(sql);
  const clock = { now: start };
  const deps = (): ConnectorDeps => ({ env, now: () => clock.now, openSql: async () => sql });
  const fetch = async (url: string, init?: RequestInit) => {
    if (url !== "/api/connector") throw new Error(`unexpected ${url}`);
    return (await C()).handleOwner(new Request(`${ORIGIN}/api/connector`, { method: "POST", headers: { "content-type": "application/json", origin: ORIGIN }, body: init?.body as string }), deps());
  };
  return { db, sql, clock, deps, fetch, close: () => (on ? on.end() : db!.close()) };
}

/**
 * Task 6: the same harness on a real PostgreSQL (STRATOVELL_PG_TEST_URL), in a schema of its own that is dropped
 * afterwards. It refuses to run unless that schema is the connection's search path.
 */
export async function postgresHarness(start: Date, url: string): Promise<Harness> {
  const schema = `stratovell_test_${schemaBytes(6).toString("hex")}`;
  const admin = await pgSql(url);
  await admin.query(`create schema ${schema}`);
  const scoped = new URL(url);
  scoped.searchParams.set("options", `-c search_path=${schema}`);
  const sql = await pgSql(scoped.toString());
  const end = async () => {
    await sql.end().catch(() => {});
    await admin.query(`drop schema if exists ${schema} cascade`).catch(() => {});
    await admin.end();
  };
  try {
    await migrate(sql);
    const where = (await sql.query<{ s: string }>("select current_schema() as s")).rows[0]?.s;
    if (where !== schema) throw new Error("The test schema isn't the connection's search path; refusing to touch anything else.");
  } catch (err) {
    await end();
    throw err;
  }
  return harness(start, { sql, end });
}

/**
 * The harness a release-gate suite uses: the CI job's PostgreSQL when STRATOVELL_PG_TEST_URL is set (the gate then
 * fails on any skipped case), PGlite otherwise.
 */
export const gateHarness = (start: Date) => {
  const url = process.env.STRATOVELL_PG_TEST_URL;
  return url ? postgresHarness(start, url) : harness(start);
};

/** The body the browser uploads for the engagement open in the store, masked with the salt. */
export async function shareBody(m: M, salt?: string) {
  const { buildShare } = await import("@/components/connector/shareBuild");
  const { newShareSalt } = await import("@/copilot/connectorMask");
  return buildShare(store(m), salt ?? newShareSalt(), false).body;
}

/** Claude connects and the advisor consents: a share at revision 1, with Claude's access token. */
export async function connect(h: Harness, m: M, ownerKey: string) {
  const c = await C();
  const reg = await c.handleRegister(new Request(`${ORIGIN}/api/oauth/register`, { method: "POST", body: JSON.stringify({ client_name: "Claude", redirect_uris: [CLAUDE_CB] }) }), h.deps());
  const clientId = ((await reg.json()) as { client_id: string }).client_id;
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const body = await shareBody(m);
  const res = await c.handleAuthorizeDecision(
    new Request(`${ORIGIN}/api/oauth/authorize`, { method: "POST", headers: { "content-type": "application/json", origin: ORIGIN }, body: JSON.stringify({ client_id: clientId, redirect_uri: CLAUDE_CB, code_challenge: challenge, code_challenge_method: "S256", decision: "approve", owner_key: ownerKey, ...body }) }),
    h.deps()
  );
  if (res.status !== 200) throw new Error(await res.text());
  const consent = (await res.json()) as { redirect: string; grantId: string };
  const t = await c.handleToken(new Request(`${ORIGIN}/api/oauth/token`, { method: "POST", body: new URLSearchParams({ grant_type: "authorization_code", code: new URL(consent.redirect).searchParams.get("code")!, code_verifier: verifier, client_id: clientId, redirect_uri: CLAUDE_CB }).toString() }), h.deps());
  const tokens = (await t.json()) as { access_token: string };
  return { grantId: consent.grantId, salt: body.share_salt, token: tokens.access_token };
}

let rpcId = 0;
/** Claude's tool call through the connector, as text blocks. */
export async function call(h: Harness, token: string, name: string, args: Record<string, unknown> = {}) {
  const res = await (await C()).handleMcp(new Request(`${ORIGIN}/api/mcp`, { method: "POST", headers: { authorization: `Bearer ${token}` }, body: JSON.stringify({ jsonrpc: "2.0", id: ++rpcId, method: "tools/call", params: { name, arguments: args } }) }), h.deps());
  const result = ((await res.json()) as { result: { content: { text: string }[]; isError: boolean } }).result;
  return { text: result.content.map((x) => x.text).join("\n"), first: result.content[0].text, isError: result.isError };
}

/** Claude reads the brief and scope, then proposes, naming the revision given (or the one it read). */
export async function propose(h: Harness, token: string, shareRevision?: number) {
  const overview = await call(h, token, "get_portfolio_overview");
  const scope = await call(h, token, "get_scope_overview");
  const { shareRevisionIn } = await import("./shareRevision");
  const { scriptedAllocationDecision } = await import("@/copilot/testProvider");
  const brief = (JSON.parse(overview.first) as { client: { client_brief: never } }).client.client_brief;
  const d = scriptedAllocationDecision(brief, JSON.parse(scope.first) as never);
  return call(h, token, "propose_allocation", { ...d, share_revision: shareRevision ?? shareRevisionIn(overview.text) });
}

/** The browser's list of its shares. */
export async function list(h: Harness, ownerKey: string): Promise<ShareView[]> {
  const res = await h.fetch("/api/connector", { method: "POST", body: JSON.stringify({ action: "list", owner_key: ownerKey }) });
  return ((await res.json()) as { shares: ShareView[] }).shares;
}
