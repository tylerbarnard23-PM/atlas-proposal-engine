import { createHash } from "node:crypto";
import { z } from "zod";
import { canonicalJson, contentHash } from "@/engines/snapshotRecord";
import { ALLOCATION_TASK_TEXT } from "@/copilot/agent";
import { SHARED_ALTERNATIVE_NAME, connectorInputs, shareIndex } from "@/copilot/connectorInputs";
import { CopilotRequestSchema } from "@/copilot/snapshot";
import { usableRecords } from "@/engines/securityClassification";
import type { AgentContext } from "@/copilot/context";
import { COPILOT_MAX_BODY_BYTES, SHAPE_LIMITS, readBodyLimited, shapeProblem } from "@/server/requestLimits";
import type { Env } from "@/server/hosted/config";
import { keyRingFrom, open as openSealed, randomToken, seal, sha256, type KeyRing, type Sealed } from "@/server/hosted/crypto";
import { schemaReady, sqlFor, type Sql, type SqlTx } from "@/server/hosted/db";
import { CONNECTOR_MIGRATIONS } from "@/server/hosted/migrations";
import { clientBelongs, clientIdFor, connectorReadiness, credentialHash, grantOrigin, isClaudeCallback, redirectAllowed, requestOrigin, type ConnectorConfig } from "./config";
import { CONNECTOR_TOOLS, MAX_CONNECTOR_CALLS, callTool, connectorResult, replay, type Inputs, type RecordedCall } from "./session";
import { prepareToolCall } from "@/copilot/tools";
import { candidateResolverFor, type CandidateResolution, type CandidateResolver } from "@/securityData/candidates";

// #123: "Use in Claude", a remote MCP connector for Claude on the web, authorized with OAuth 2.1 (PKCE S256, dynamic
// client registration, RFC 8414/9728 metadata). The advisor's browser holds the engagement; the consent page
// (/oauth/authorize) is where they choose it, preview the minimum inputs and explicitly share them, and only that
// click uploads anything. A share (grant) is bound to the advisor's browser (the hash of a random owner key) and the
// engagement, expires after 24 hours, and is deleted with its tokens and draft on expiry or revocation. Claude's tool
// calls run the web path's allocation tools (session.ts); a validated decision waits, sealed, for the advisor's review
// in Stratovell. Stratovell itself calls no model and holds no API key here.

export interface ConnectorDeps {
  env: Env;
  now: () => Date;
  openSql: (databaseUrl: string) => Promise<Sql>;
  /** PR 6c-1: looks up a candidate's public identifiers; by default from STRATOVELL_SECURITY_DATA (off unless set). */
  resolver?: CandidateResolver;
}
export const defaultConnectorDeps = (): ConnectorDeps => ({ env: process.env, now: () => new Date(), openSql: sqlFor });

export const GRANT_HOURS = 24;
export const ACCESS_SECONDS = 3600;
export const CODE_SECONDS = 300;
export const SCOPE = "stratovell.allocation";
const PROTOCOL_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26"];
const UNAVAILABLE = "Use in Claude isn't available on this site right now.";
/** Dual-domain migration: a request for a host that isn't on the allowlist (STRATOVELL_PUBLIC_ORIGINS). */
const NOT_OURS = "This address isn't one of Stratovell's addresses.";

const NO_STORE = { "cache-control": "no-store" };
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization, content-type, mcp-protocol-version, mcp-session-id", "access-control-allow-methods": "GET, POST, OPTIONS" };
const json = (body: unknown, status = 200, headers: Record<string, string> = {}) => Response.json(body, { status, headers: { ...NO_STORE, ...headers } });
const oauthError = (error: string, description: string, status = 400) => json({ error, error_description: description }, status, CORS);

/**
 * `origin`: the address this request is for (requestOrigin). Every credential, share and link it handles belongs to
 * that address; `grantOrigin` is what a share made here records (null at the legacy origin).
 */
type Ctx = { ok: true; cfg: ConnectorConfig; origin: string; grantOrigin: string | null; sql: Sql; ring: KeyRing; resolver: CandidateResolver };
type Refusal = { ok: false; status: number; error: string };

const reported = new Set<string>();
async function contextOf(deps: ConnectorDeps, req?: Request | null): Promise<Ctx | Refusal> {
  const ready = connectorReadiness(deps.env);
  if (!ready.ok) {
    const key = ready.reasons.join("|");
    if (!reported.has(key) && deps.env.STRATOVELL_CONNECTOR === "1") {
      reported.add(key);
      console.warn(`[stratovell connector] unavailable: ${ready.reasons.join(" ")}`);
    }
    return { ok: false, status: 503, error: UNAVAILABLE };
  }
  // The address comes from the request's own Host, matched exactly against the allowlist; nothing else is read or
  // written for a host that isn't on it.
  const origin = requestOrigin(req, ready.config);
  if (!origin) return { ok: false, status: 421, error: NOT_OURS };
  try {
    const sql = await deps.openSql(ready.config.databaseUrl);
    if (!(await schemaReady(sql, CONNECTOR_MIGRATIONS))) return { ok: false, status: 503, error: UNAVAILABLE };
    const ring = keyRingFrom(deps.env.STRATOVELL_CREDENTIAL_KEYS);
    // Expired shares go, with their codes, tokens and drafts (cascade); so do expired codes and tokens.
    const now = deps.now().toISOString();
    await sql.query("delete from stratovell_connector_grants where expires_at <= $1", [now]);
    await sql.query("delete from stratovell_connector_codes where expires_at <= $1", [now]);
    await sql.query("delete from stratovell_connector_tokens where expires_at <= $1", [now]);
    return { ok: true, cfg: ready.config, origin, grantOrigin: grantOrigin(origin, ready.config), sql, ring, resolver: deps.resolver ?? candidateResolverFor(deps.env) };
  } catch {
    return { ok: false, status: 503, error: UNAVAILABLE };
  }
}

const mcpUrl = (origin: string) => `${origin}/api/mcp`;
/** How this address stores a code, token or owner key (credentialHash: plain SHA-256 at the legacy origin only). */
const hashAt = (c: Ctx, secret: string) => credentialHash(secret, c.origin, c.cfg);
const aad = (grantId: string) => `connector:${grantId}`;
type Part = "inputs" | "calls" | "draft" | "engagement";
const sealJson = (ring: KeyRing, value: unknown, grantId: string, part: Part) => seal(ring, JSON.stringify(value), aad(grantId), part);
function openJson<T>(ring: KeyRing, s: Sealed | null, grantId: string, part: Part): T | null {
  if (!s) return null;
  const text = openSealed(ring, s, aad(grantId), part);
  return text == null ? null : (JSON.parse(text) as T);
}
/** The browser's request comes from this address's own page: never from the other address, or anywhere else. */
const sameOrigin = (req: Request, c: Ctx) => req.headers.get("origin") === c.origin;
const parsed = <T>(v: T | string) => (typeof v === "string" ? (JSON.parse(v) as T) : v);
/** Where the advisor reviews one share's draft (Codex review of #125, finding 4): an opaque share id, checked in their browser. */
export const reviewUrl = (cfg: Pick<ConnectorConfig, "origin">, grantId: string) => `${cfg.origin}/copilot?share=${encodeURIComponent(grantId)}`;
const OWNER_KEY = /^[A-Za-z0-9_-]{43}$/;
const s256 = (verifier: string) => createHash("sha256").update(verifier, "ascii").digest("base64url");

// --- Share revisions and events (redesign Task 4) ------------------------------------------------------------------
// Every consented share and update gets a revision the server assigns (1, then +1 per update). Each confirmed step is
// an event: kinds, revisions, times, the server's content hash and a short reason, never client data.

const IDEMPOTENCY_KEY = /^[A-Za-z0-9_.:-]{16,128}$/;
type EventKind = "shared" | "updated" | "retrieved" | "decided" | "refused";
/** SHA-256 of the canonical JSON of what the server keeps for a share: the same content always hashes the same. */
const shareHash = (inputs: Inputs, engagement: unknown) => sha256(canonicalJson({ inputs, engagement }));
async function addEvent(tx: SqlTx, grantId: string, e: { revision: number; kind: EventKind; at: Date; key?: string; hash?: string; verified?: boolean; detail?: string }) {
  await tx.query("insert into stratovell_connector_events (grant_id, revision, kind, at, idempotency_key, content_hash, verified, detail) values ($1, $2, $3, $4, $5, $6, $7, $8)", [
    grantId,
    e.revision,
    e.kind,
    e.at.toISOString(),
    e.key ?? null,
    e.hash ?? null,
    e.verified ?? null,
    e.detail ?? null,
  ]);
}
type EventRow = { revision: number; kind: EventKind; at: string | Date; content_hash: string | null; verified: boolean | null; detail: string | null };
/**
 * Codex's review of 260fbd0, finding 3: a share's events, read in the same statement as its row (one statement, one
 * snapshot), so a status response never pairs a revision with another revision's events, or a decision with no draft.
 */
const EVENTS_OF_G =
  "coalesce((select json_agg(json_build_object('revision', e.revision, 'kind', e.kind, 'at', e.at, 'content_hash', e.content_hash, 'verified', e.verified, 'detail', e.detail) order by e.id) from stratovell_connector_events e where e.grant_id = g.id), '[]'::json) as events";
/**
 * Finding 2: marks this transaction's writes as the revision-aware code's. Migration 0003's triggers treat every other
 * write to a share as the released code's: its shares and updates are recorded as untracked revisions, its drafts
 * refused. Local to the transaction.
 */
const asRevisionAware = (tx: SqlTx) => tx.query("select set_config('stratovell.connector_writer', 'revision-aware', true)");
const iso = (d: string | Date) => new Date(d).toISOString();

export interface ShareEvent {
  kind: EventKind;
  revision: number;
  at: string;
  /** Decided events: whether the decision named this revision and its reads were recorded at it. */
  verified?: boolean;
  /**
   * Refused events: "missing", "invalid", "stale", "already_decided" or "unverified". A share or update the released
   * code wrote while it overlapped this one (a deploy, a rollback): "untracked". Decided events (the review of 47512c3):
   * "question" or "proposal"; none on an event saved before that.
   */
  detail?: string;
}
type GrantRevision = { revision: number; revision_mode: "legacy" | "tracked"; has_draft: boolean; draft_revision: number | null; events: EventRow[] | string };
/** The review of 47512c3: what Claude returned, when the server recorded it. Events saved before that have no type. */
export type DecisionKind = "question" | "proposal";
const decisionKind = (detail: string | null | undefined): DecisionKind | null => (detail === "question" || detail === "proposal" ? detail : null);
/** The share's current revision and what the server has confirmed about it, from its row and its events (one snapshot). */
function revisionView(g: GrantRevision) {
  const revision = Number(g.revision);
  const draftRevision = g.draft_revision == null ? null : Number(g.draft_revision);
  const events = parsed(g.events).map((e) => ({ ...e, revision: Number(e.revision) }));
  const at = events.filter((e) => e.revision === revision);
  const saved = at.filter((e) => e.kind === "shared" || e.kind === "updated").at(-1);
  const retrieved = at.find((e) => e.kind === "retrieved");
  // Finding 1: a decision is the draft the revision-aware code saved for this revision. A draft with no revision
  // (saved before the migration) is historical: it is kept and shown, with no revision claimed for it.
  const decided = g.has_draft && draftRevision === revision ? at.filter((e) => e.kind === "decided").at(-1) : undefined;
  return {
    revision,
    revisionMode: g.revision_mode,
    sharedAt: saved ? iso(saved.at) : null,
    contentHash: saved?.content_hash ?? null,
    retrieved: retrieved ? { revision, at: iso(retrieved.at) } : null,
    decision: decided ? { revision, at: iso(decided.at), verified: decided.verified === true, ...(decisionKind(decided.detail) ? { kind: decisionKind(decided.detail)! } : {}) } : null,
    draftProvenance: !g.has_draft ? null : draftRevision === null ? ("historical" as const) : ("verified" as const),
    timeline: events.map((e): ShareEvent => ({ kind: e.kind, revision: e.revision, at: iso(e.at), ...(e.kind === "decided" ? { verified: e.verified === true } : {}), ...(e.detail ? { detail: e.detail } : {}) })),
  };
}

/**
 * PR 6a: the MCP endpoint's body limit. The largest decision the tool's schema allows (12 groups, every text at its
 * maximum in three-byte characters) fits (tests/proposalLimits.test.ts); the earlier 200,000 bytes couldn't carry it.
 */
export const MCP_MAX_BODY_BYTES = COPILOT_MAX_BODY_BYTES;

const savedNote = (cfg: Pick<ConnectorConfig, "origin">, grantId: string) =>
  `Saved for the advisor's review in Stratovell: ${reviewUrl(cfg, grantId)} (open it in the browser they shared from). Nothing has been added, approved or issued: the advisor reviews the draft there, adds what they choose and approves it before any proposal.`;

/** What Claude is told when a decision names a revision other than the share's current one. */
export const staleDecision = (s: number, n: number) =>
  `This decision is for update ${s}, but the advisor's latest update is ${n}. Nothing was saved. Call get_portfolio_overview and get_scope_overview to read update ${n}, then call propose_allocation again with share_revision ${n}.`;
/** What Claude is told when the current revision's brief and scope weren't both read through the share. */
export const missingRevision = (n: number) =>
  `propose_allocation needs share_revision: the share revision Stratovell reported with get_portfolio_overview. The advisor's latest update is ${n}. Nothing was saved. Call get_portfolio_overview and get_scope_overview to read update ${n}, then call propose_allocation again with share_revision ${n}.`;
export const alreadyDecided = (n: number) =>
  `A proposal was already returned for update ${n} and is waiting for the advisor's review. Nothing was saved. If a new proposal is needed, ask the advisor to share an update from Stratovell.`;
export const unverifiedDecision = (n: number) =>
  `Stratovell has no record that update ${n}'s client brief and investment scope were read through this share. Call get_portfolio_overview and get_scope_overview, read the results, then call propose_allocation again with share_revision ${n}.`;
const invalidRevision = (n: number) =>
  `share_revision must be a whole number: the share revision Stratovell reported with get_portfolio_overview. The advisor's latest update is ${n}. Nothing was saved. Call get_portfolio_overview and get_scope_overview to read update ${n}, then call propose_allocation again with share_revision ${n}.`;
const revisionNote = (n: number) => `Stratovell share revision: ${n}. When you call propose_allocation, set share_revision to ${n}.`;
const READS = ["get_portfolio_overview", "get_scope_overview"] as const;
/** PR 5b: the evidence reads carry the revision too, so a cited ref names the update it was read at (not required before a decision). */
const NOTED = [...READS, "get_client_evidence", "get_exposures"] as const;

// --- Status and metadata -------------------------------------------------------------------------------------------

/** GET /api/connector: whether Use in Claude is available here, and its MCP address. No data, no secret. */
export async function handleConnectorStatus(req: Request | null, deps: ConnectorDeps = defaultConnectorDeps()): Promise<Response> {
  const c = await contextOf(deps, req);
  return json(c.ok ? { available: true, mcpUrl: mcpUrl(c.origin), grantHours: GRANT_HOURS } : { available: false, mcpUrl: null, message: c.error });
}

/** GET /.well-known/oauth-authorization-server (RFC 8414). */
export async function handleAuthServerMetadata(req: Request | null, deps: ConnectorDeps = defaultConnectorDeps()): Promise<Response> {
  const c = await contextOf(deps, req);
  if (!c.ok) return json({ error: c.error }, c.status, CORS);
  // Each address is its own issuer, with its own endpoints (RFC 8414 §3.3: the issuer is the address it was fetched from).
  const o = c.origin;
  return json(
    {
      issuer: o,
      authorization_endpoint: `${o}/oauth/authorize`,
      token_endpoint: `${o}/api/oauth/token`,
      registration_endpoint: `${o}/api/oauth/register`,
      revocation_endpoint: `${o}/api/oauth/revoke`,
      response_types_supported: ["code"],
      grant_types_supported: ["authorization_code", "refresh_token"],
      code_challenge_methods_supported: ["S256"],
      token_endpoint_auth_methods_supported: ["none"],
      scopes_supported: [SCOPE],
    },
    200,
    CORS
  );
}

/** GET /.well-known/oauth-protected-resource (RFC 9728): the MCP endpoint and its authorization server. */
export async function handleProtectedResourceMetadata(req: Request | null, deps: ConnectorDeps = defaultConnectorDeps()): Promise<Response> {
  const c = await contextOf(deps, req);
  if (!c.ok) return json({ error: c.error }, c.status, CORS);
  return json({ resource: mcpUrl(c.origin), authorization_servers: [c.origin], scopes_supported: [SCOPE], bearer_methods_supported: ["header"], resource_name: "Stratovell" }, 200, CORS);
}

// --- Dynamic client registration (RFC 7591) ------------------------------------------------------------------------

export async function handleRegister(req: Request, deps: ConnectorDeps = defaultConnectorDeps()): Promise<Response> {
  const c = await contextOf(deps, req);
  if (!c.ok) return json({ error: c.error }, c.status, CORS);
  const read = await readBodyLimited(req, 16_000);
  if (!read.ok) return oauthError("invalid_client_metadata", "Send a small JSON object.");
  let body: Record<string, unknown>;
  try {
    body = JSON.parse(read.text);
  } catch {
    return oauthError("invalid_client_metadata", "Send a small JSON object.");
  }
  const uris = Array.isArray(body.redirect_uris) ? body.redirect_uris : [];
  if (uris.length === 0 || uris.length > 5 || !uris.every((u) => redirectAllowed(u, c.cfg)))
    return oauthError("invalid_redirect_uri", c.cfg.local ? "Redirect URIs must be Claude's connector callbacks or, on this local check, a loopback address." : "Only Claude's connector callbacks can be registered.");
  const name = typeof body.client_name === "string" && body.client_name.trim() ? body.client_name.trim().slice(0, 100) : "An MCP client";
  const clientId = clientIdFor(randomToken().slice(0, 24), c.origin, c.cfg);
  await c.sql.query("insert into stratovell_connector_clients (client_id, client_name, redirect_uris, created_at) values ($1, $2, $3, $4)", [clientId, name, JSON.stringify(uris), deps.now().toISOString()]);
  return json(
    { client_id: clientId, client_id_issued_at: Math.floor(deps.now().getTime() / 1000), client_name: name, redirect_uris: uris, token_endpoint_auth_method: "none", grant_types: ["authorization_code", "refresh_token"], response_types: ["code"], scope: SCOPE },
    201,
    CORS
  );
}

// --- Authorization: the consent page's checks and the advisor's decision -------------------------------------------

const AuthParams = z.object({
  response_type: z.literal("code").optional(),
  client_id: z.string().min(1).max(200),
  redirect_uri: z.string().min(1).max(500),
  state: z.string().max(1000).optional(),
  code_challenge: z.string().regex(/^[A-Za-z0-9._~-]{43,128}$/),
  code_challenge_method: z.literal("S256"),
  resource: z.string().max(500).optional(),
  scope: z.string().max(200).optional(),
});
type AuthParamsT = z.infer<typeof AuthParams>;

async function checkClient(c: Ctx, p: AuthParamsT): Promise<{ ok: true; name: string } | { ok: false; error: string }> {
  const cfg = c.cfg;
  // A client registered at the other address isn't this address's client.
  const row = clientBelongs(p.client_id, c.origin, cfg)
    ? (await c.sql.query<{ client_name: string; redirect_uris: string[] | string }>("select client_name, redirect_uris from stratovell_connector_clients where client_id = $1", [p.client_id])).rows[0]
    : undefined;
  if (!row) return { ok: false, error: "This connection request names an app Stratovell doesn't know. Start again from Claude." };
  const uris = typeof row.redirect_uris === "string" ? (JSON.parse(row.redirect_uris) as string[]) : row.redirect_uris;
  if (!uris.includes(p.redirect_uri) || !redirectAllowed(p.redirect_uri, cfg)) return { ok: false, error: "This connection request's return address isn't registered. Start again from Claude." };
  // The audience is this address's own MCP endpoint: the other address's resource is another service's.
  if (p.resource && p.resource !== mcpUrl(c.origin) && p.resource !== c.origin) return { ok: false, error: "This connection request is for another service." };
  return { ok: true, name: row.client_name };
}

/** GET /api/oauth/authorize?…: validates a request for the consent page. Reads only: nothing is created or uploaded. */
export async function handleAuthorizeCheck(req: Request, deps: ConnectorDeps = defaultConnectorDeps()): Promise<Response> {
  const c = await contextOf(deps, req);
  if (!c.ok) return json({ error: c.error }, c.status);
  const parsed = AuthParams.safeParse(Object.fromEntries(new URL(req.url).searchParams));
  if (!parsed.success) return json({ error: "This connection request is incomplete or uses an unsupported method (PKCE S256 is required). Start again from Claude." }, 400);
  const client = await checkClient(c, parsed.data);
  if (!client.ok) return json({ error: client.error }, 400);
  const claude = isClaudeCallback(parsed.data.redirect_uri);
  return json({ client: { name: client.name, claude, returnHost: new URL(parsed.data.redirect_uri).host }, grantHours: GRANT_HOURS });
}

const Decision = AuthParams.extend({
  decision: z.enum(["approve", "deny"]),
  owner_key: z.string().regex(OWNER_KEY).optional(),
  inputs: CopilotRequestSchema.shape.snapshot.optional(),
  engagement: CopilotRequestSchema.shape.context.optional(),
  /** The consent page's tab was in the fictional sample: the review link then leads back into the sample. */
  from_sample: z.boolean().optional(),
  /** The share's random salt: its IDs are share-scoped; the browser maps a returned draft back with it. */
  share_salt: z.string().regex(/^[0-9a-f]{32}$/).optional(),
});

type ShareBody = { inputs?: unknown; engagement?: unknown; from_sample?: boolean; share_salt?: string };

/**
 * The share as the server keeps it, from what the consent page (or a re-share) sent: the same scope rule and allowlists
 * as the preview, applied again, and an engagement reference without the alternative's name. Shared by the first
 * Share and by "Share the update with Claude".
 */
function validatedShare(b: ShareBody): { ok: true; inputs: Inputs; engagement: AgentContext & { fromSample: boolean; shareSalt?: string } } | { ok: false; status: number; error: string } {
  const snapshot = b.inputs as { workingDraft?: unknown; classifications?: unknown } | undefined;
  if (!snapshot || !b.engagement || !snapshot.workingDraft) return { ok: false, status: 400, error: "Choose the engagement and approve what is shared first." };
  // Final review F2: the schema checks only a record's key, so only usable records are re-shared (the client PDF's
  // predicate, as in the final-PDF route and the Copilot request): a malformed one is ignored, never a 500.
  const inputs = connectorInputs((snapshot.classifications === undefined ? snapshot : { ...snapshot, classifications: usableRecords(snapshot.classifications) }) as never);
  const engagement = { ...(b.engagement as AgentContext), alternativeName: SHARED_ALTERNATIVE_NAME, fromSample: b.from_sample === true, ...(b.share_salt ? { shareSalt: b.share_salt } : {}) };
  if (inputs.client.id !== engagement.clientId || inputs.workingDraft.id !== engagement.alternativeId) return { ok: false, status: 400, error: "The engagement and its inputs don't match. Reload the page and try again." };
  if (inputs.accounts.length === 0) return { ok: false, status: 400, error: "The active proposal's scope has no accounts, so there is nothing to share. Choose accounts on the allocation desk first." };
  return { ok: true, inputs, engagement };
}

/**
 * POST /api/oauth/authorize (from the consent page only): the advisor's explicit choice. Approve uploads the minimum
 * inputs they previewed, as a share bound to their browser and the engagement, and returns Claude's redirect with a
 * single-use code. Deny returns Claude's redirect with access_denied. Nothing is stored for a denial.
 */
export async function handleAuthorizeDecision(req: Request, deps: ConnectorDeps = defaultConnectorDeps()): Promise<Response> {
  const c = await contextOf(deps, req);
  if (!c.ok) return json({ error: c.error }, c.status);
  if (!sameOrigin(req, c)) return json({ error: "Approve the connection from this site's own page." }, 403);
  const read = await readBodyLimited(req, COPILOT_MAX_BODY_BYTES);
  if (!read.ok) return json({ error: read.tooLarge ? "This engagement is too large to share in one go." : "Send JSON." }, read.tooLarge ? 413 : 400);
  let body: unknown;
  try {
    body = JSON.parse(read.text);
  } catch {
    return json({ error: "Send JSON." }, 400);
  }
  const tooLarge = shapeProblem(body, SHAPE_LIMITS);
  if (tooLarge) return json({ error: tooLarge }, 400);
  const parsed = Decision.safeParse(body);
  if (!parsed.success) return json({ error: "This connection request is incomplete. Start again from Claude." }, 400);
  const p = parsed.data;
  const client = await checkClient(c, p);
  if (!client.ok) return json({ error: client.error }, 400);
  const back = new URL(p.redirect_uri);
  if (p.state !== undefined) back.searchParams.set("state", p.state);
  if (p.decision === "deny") {
    back.searchParams.set("error", "access_denied");
    return json({ redirect: back.href });
  }
  if (!p.owner_key) return json({ error: "Choose the engagement and approve what is shared first." }, 400);
  const v = validatedShare(p);
  if (!v.ok) return json({ error: v.error }, v.status);
  const { inputs, engagement } = v;
  const now = deps.now();
  const grantId = `grant_${randomToken().slice(0, 24)}`;
  const code = randomToken();
  const contentHash = shareHash(inputs, engagement);
  await c.sql.transaction(async (tx) => {
    await asRevisionAware(tx);
    await tx.query(
      // Dual domains: the share records the address it was approved at (null at the legacy origin), and its owner key is
      // stored the way this address stores secrets.
      "insert into stratovell_connector_grants (id, owner_hash, client_id, redirect_uri, engagement, inputs, calls, draft, created_at, expires_at, revision, revision_mode, origin) values ($1, $2, $3, $4, $5, $6, $7, null, $8, $9, 1, 'tracked', $10)",
      // The engagement (with the alternative's own name) is sealed like the inputs: nothing identifying is stored in the clear.
      [grantId, hashAt(c, p.owner_key!), p.client_id, p.redirect_uri, JSON.stringify(sealJson(c.ring, engagement, grantId, "engagement")), JSON.stringify(sealJson(c.ring, inputs, grantId, "inputs")), JSON.stringify(sealJson(c.ring, [], grantId, "calls")), now.toISOString(), new Date(now.getTime() + GRANT_HOURS * 3_600_000).toISOString(), c.grantOrigin]
    );
    await tx.query("insert into stratovell_connector_codes (code_hash, grant_id, client_id, redirect_uri, code_challenge, expires_at) values ($1, $2, $3, $4, $5, $6)", [hashAt(c, code), grantId, p.client_id, p.redirect_uri, p.code_challenge, new Date(now.getTime() + CODE_SECONDS * 1000).toISOString()]);
    await addEvent(tx, grantId, { revision: 1, kind: "shared", at: now, hash: contentHash });
  });
  back.searchParams.set("code", code);
  return json({ redirect: back.href, grantId, revision: 1, contentHash });
}

// --- Tokens ----------------------------------------------------------------------------------------------------------

async function formOrJson(req: Request): Promise<Record<string, string> | null> {
  const read = await readBodyLimited(req, 16_000);
  if (!read.ok) return null;
  const type = req.headers.get("content-type") ?? "";
  try {
    if (type.includes("application/json")) {
      const o = JSON.parse(read.text) as Record<string, unknown>;
      return Object.fromEntries(Object.entries(o).map(([k, v]) => [k, String(v)]));
    }
    return Object.fromEntries(new URLSearchParams(read.text));
  } catch {
    return null;
  }
}

async function issueTokens(c: Ctx, tx: SqlTx, grantId: string, grantExpires: Date, now: Date) {
  const access = randomToken();
  const refresh = randomToken();
  const accessExpires = new Date(Math.min(now.getTime() + ACCESS_SECONDS * 1000, grantExpires.getTime()));
  await tx.query("insert into stratovell_connector_tokens (token_hash, grant_id, kind, expires_at) values ($1, $2, 'access', $3), ($4, $2, 'refresh', $5)", [hashAt(c, access), grantId, accessExpires.toISOString(), hashAt(c, refresh), grantExpires.toISOString()]);
  return { access_token: access, token_type: "Bearer", expires_in: Math.max(1, Math.floor((accessExpires.getTime() - now.getTime()) / 1000)), refresh_token: refresh, scope: SCOPE };
}

/** POST /api/oauth/token: authorization_code (PKCE S256, single-use code) or refresh_token (rotated). */
export async function handleToken(req: Request, deps: ConnectorDeps = defaultConnectorDeps()): Promise<Response> {
  const c = await contextOf(deps, req);
  if (!c.ok) return json({ error: "temporarily_unavailable", error_description: c.error }, c.status, CORS);
  const p = await formOrJson(req);
  if (!p) return oauthError("invalid_request", "Send the token request as a form.");
  const now = deps.now();
  if (p.grant_type === "authorization_code") {
    // RFC 6749 §4.1.3: a public client identifies itself and repeats the return address it used (Codex review of #125).
    if (!p.code || !p.code_verifier || !/^[A-Za-z0-9._~-]{43,128}$/.test(p.code_verifier)) return oauthError("invalid_request", "code and a PKCE code_verifier are required.");
    if (!p.client_id || !p.redirect_uri) return oauthError("invalid_request", "client_id and redirect_uri are required.");
    return c.sql.transaction(async (tx) => {
      // Single use: the code is deleted as it is read, whatever happens next. Only this address's codes: one issued at
      // another address is never found here, so an attempt here can't consume it.
      const row = (
        await tx.query<{ grant_id: string; client_id: string; redirect_uri: string; code_challenge: string; expires_at: string | Date }>(
          "delete from stratovell_connector_codes k using stratovell_connector_grants g where k.code_hash = $1 and g.id = k.grant_id and g.origin is not distinct from $2 returning k.grant_id, k.client_id, k.redirect_uri, k.code_challenge, k.expires_at",
          [hashAt(c, p.code), c.grantOrigin]
        )
      ).rows[0];
      if (!row || new Date(row.expires_at) <= now) return oauthError("invalid_grant", "The authorization code is invalid, used or expired.");
      if (p.client_id !== row.client_id || p.redirect_uri !== row.redirect_uri) return oauthError("invalid_grant", "The authorization code was issued to another client or return address.");
      if (s256(p.code_verifier) !== row.code_challenge) return oauthError("invalid_grant", "The PKCE code verifier doesn't match.");
      // The code's share must be this address's (defence in depth: the code's hash already binds it to the address).
      const grant = (await tx.query<{ expires_at: string | Date }>("select expires_at from stratovell_connector_grants where id = $1 and origin is not distinct from $2", [row.grant_id, c.grantOrigin])).rows[0];
      if (!grant) return oauthError("invalid_grant", "This share was stopped or has expired.");
      return json(await issueTokens(c, tx, row.grant_id, new Date(grant.expires_at), now), 200, CORS);
    });
  }
  if (p.grant_type === "refresh_token") {
    if (!p.refresh_token || !p.client_id) return oauthError("invalid_request", "refresh_token and client_id are required.");
    return c.sql.transaction(async (tx) => {
      // The originating client only: checked before the token is used, so another client can't spend it.
      const row = (await tx.query<{ grant_id: string; client_id: string; expires_at: string | Date }>(
        "select t.grant_id, g.client_id, g.expires_at from stratovell_connector_tokens t join stratovell_connector_grants g on g.id = t.grant_id where t.token_hash = $1 and t.kind = 'refresh' and t.expires_at > $2 and g.origin is not distinct from $3 for update of t",
        [hashAt(c, p.refresh_token), now.toISOString(), c.grantOrigin]
      )).rows[0];
      if (!row || row.client_id !== p.client_id) return oauthError("invalid_grant", "The refresh token is invalid, used, expired, or belongs to another client.");
      await tx.query("delete from stratovell_connector_tokens where token_hash = $1", [hashAt(c, p.refresh_token)]);
      return json(await issueTokens(c, tx, row.grant_id, new Date(row.expires_at), now), 200, CORS);
    });
  }
  return oauthError("unsupported_grant_type", "Use authorization_code or refresh_token.");
}

/** POST /api/oauth/revoke (RFC 7009): a refresh token ends its whole share; an access token only itself. Always 200. */
export async function handleRevoke(req: Request, deps: ConnectorDeps = defaultConnectorDeps()): Promise<Response> {
  const c = await contextOf(deps, req);
  if (!c.ok) return json({ error: c.error }, c.status, CORS);
  const p = await formOrJson(req);
  if (p?.token) {
    // Only this address's tokens: a token issued at the other address is unknown here, and stays valid there.
    const row = (
      await c.sql.query<{ grant_id: string; kind: string }>(
        "delete from stratovell_connector_tokens t using stratovell_connector_grants g where t.token_hash = $1 and g.id = t.grant_id and g.origin is not distinct from $2 returning t.grant_id, t.kind",
        [hashAt(c, p.token), c.grantOrigin]
      )
    ).rows[0];
    if (row?.kind === "refresh") await c.sql.query("delete from stratovell_connector_grants where id = $1 and origin is not distinct from $2", [row.grant_id, c.grantOrigin]);
  }
  return new Response(null, { status: 200, headers: { ...NO_STORE, ...CORS } });
}

// --- The advisor's own shares (from their browser) ----------------------------------------------------------------

const OwnerBody = z.object({
  action: z.enum(["list", "draft", "revoke", "update"]),
  owner_key: z.string().regex(OWNER_KEY),
  grant_id: z.string().max(100).optional(),
  // "update" (Codex re-review of #125, finding 3): the advisor shares the updated engagement, with fresh consent, through
  // the share and connector they already have.
  inputs: CopilotRequestSchema.shape.snapshot.optional(),
  engagement: CopilotRequestSchema.shape.context.optional(),
  from_sample: z.boolean().optional(),
  share_salt: z.string().regex(/^[0-9a-f]{32}$/).optional(),
  // Redesign Task 4: the revision this update was based on and the browser's key for this one request. Optional in the
  // schema because other actions don't send them; an update without both is refused (Codex's review of 58c81df, item 5).
  base_revision: z.number().int().min(1).optional(),
  idempotency_key: z.string().regex(IDEMPOTENCY_KEY).optional(),
});

export interface ShareView {
  id: string;
  clientName: string;
  claude: boolean;
  /** The engagement as shared (its salt is the owner's own: the share's ids are masked with it). */
  engagement: AgentContext & { fromSample?: boolean; shareSalt?: string };
  createdAt: string;
  expiresAt: string;
  hasDraft: boolean;
  /** The share's current revision, assigned by the server. */
  revision: number;
  /** "tracked": made by the revision-aware code. "legacy": made before it (or by the released code beside it). */
  revisionMode: "legacy" | "tracked";
  /** When the current revision was shared, and the server's hash of its content (null for a share made before revisions). */
  sharedAt: string | null;
  contentHash: string | null;
  /** Claude read the current revision's client brief through the share. */
  retrieved: { revision: number; at: string } | null;
  /** The draft returned for the current revision: it named the revision, and its reads were recorded at it. */
  decision: { revision: number; at: string; verified: boolean; kind?: DecisionKind } | null;
  /** "verified": the draft is the current revision's decision. "historical": saved before revisions, none claimed. */
  draftProvenance: "verified" | "historical" | null;
  /** Every confirmed event of the share, oldest first. */
  timeline: ShareEvent[];
}

/** An owner-action refusal the browser can act on: a stable code, and whether sending the same request again may work. */
type OwnerCode = "share_ended" | "other_engagement" | "stale_base" | "key_conflict" | "invalid" | "unavailable";
const refuse = (status: number, code: OwnerCode, error: string, extra: Record<string, unknown> = {}) => json({ error, code, retryable: code === "unavailable", ...extra }, status);
const ENDED = "This share was stopped, has expired, or wasn't made from this browser.";
const OUT_OF_DATE = "This page is out of date. Reload Stratovell and share again.";

/**
 * POST /api/connector {action, owner_key, grant_id}: list this browser's shares, fetch a returned draft, update a share,
 * or stop sharing. Only the browser holding the owner key sees, changes or ends its shares.
 */
export async function handleOwner(req: Request, deps: ConnectorDeps = defaultConnectorDeps()): Promise<Response> {
  const c = await contextOf(deps, req);
  if (!c.ok) return refuse(c.status, "unavailable", c.error);
  if (!sameOrigin(req, c)) return json({ error: "Use this from Stratovell itself." }, 403);
  const read = await readBodyLimited(req, COPILOT_MAX_BODY_BYTES);
  if (!read.ok) return read.tooLarge ? json({ error: "This engagement is too large to share in one go.", code: "invalid", retryable: false }, 413) : refuse(400, "invalid", "Send JSON.");
  let body;
  try {
    const raw = JSON.parse(read.text);
    const tooLarge = shapeProblem(raw, SHAPE_LIMITS);
    if (tooLarge) return refuse(400, "invalid", tooLarge);
    body = OwnerBody.safeParse(raw);
  } catch {
    return refuse(400, "invalid", "Send JSON.");
  }
  if (!body.success) return refuse(400, "invalid", "Send JSON.");
  const { action, owner_key, grant_id, base_revision, idempotency_key } = body.data;
  // Dual domains: a share belongs to the owner key AND the address. Every statement below names both.
  const owner = hashAt(c, owner_key);
  const at = c.grantOrigin;
  const now = deps.now();
  if (action === "list") {
    const rows = (
      await c.sql.query<{ id: string; client_name: string; redirect_uri: string; engagement: AgentContext | string; created_at: string | Date; expires_at: string | Date } & GrantRevision>(
        `select g.id, c.client_name, g.redirect_uri, g.engagement, g.created_at, g.expires_at, (g.draft is not null) as has_draft, g.revision, g.revision_mode, g.draft_revision, ${EVENTS_OF_G} from stratovell_connector_grants g join stratovell_connector_clients c on c.client_id = g.client_id where g.owner_hash = $1 and g.origin is not distinct from $2 order by g.created_at desc`,
        [owner, at]
      )
    ).rows;
    const shares: ShareView[] = rows.map((r) => ({
      id: r.id,
      clientName: r.client_name,
      claude: isClaudeCallback(r.redirect_uri),
      engagement: openJson<AgentContext>(c.ring, parsed(r.engagement as unknown as Sealed | string), r.id, "engagement")!,
      createdAt: iso(r.created_at),
      expiresAt: iso(r.expires_at),
      hasDraft: !!r.has_draft,
      ...revisionView(r),
    }));
    return json({ shares });
  }
  if (!grant_id) return refuse(400, "invalid", "Name the share.");
  if (action === "update") {
    // Fresh consent on the advisor's own page: the share's inputs and engagement are replaced, its recorded calls and
    // draft cleared, and the server assigns the next revision. The tokens, review link and expiry stay, so Claude's
    // existing connector keeps working.
    // Codex's review of 58c81df, item 5: every update names the revision it was based on and its request key. A page from
    // before revision-aware sharing (an older tab, however long it was left open) sends neither and is refused, so it can
    // never overwrite a newer update. Nothing is written.
    if (base_revision === undefined || idempotency_key === undefined) return refuse(400, "invalid", OUT_OF_DATE);
    const v = validatedShare(body.data);
    if (!v.ok) return refuse(v.status, "invalid", v.error);
    const hash = shareHash(v.inputs, v.engagement);
    // Codex's review of ade5f00, finding 2: an update stays within the engagement the advisor first approved for this
    // share: the same client, proposal (alternative), sample status and masking salt, checked against the stored share
    // under a row lock, atomically with the update. Inputs and scope may change within it; anything else changes nothing.
    // Task 4: under the same lock, a repeated request key returns what it saved, and an update based on an older
    // revision is refused, so a retry or a stale tab never overwrites newer information.
    return c.sql.transaction(async (tx) => {
      await asRevisionAware(tx);
      const row = (await tx.query<{ engagement: Sealed | string; revision: number }>("select engagement, revision from stratovell_connector_grants where id = $1 and owner_hash = $2 and origin is not distinct from $3 for update", [grant_id, owner, at])).rows[0];
      if (!row) return refuse(404, "share_ended", ENDED);
      const latest = Number(row.revision);
      const was = openJson<AgentContext & { fromSample?: boolean; shareSalt?: string }>(c.ring, parsed(row.engagement), grant_id, "engagement");
      const next = v.engagement;
      const same = !!was && was.clientId === next.clientId && was.alternativeId === next.alternativeId && !!was.fromSample === !!next.fromSample && (was.shareSalt ?? null) === (next.shareSalt ?? null);
      if (!same) return refuse(409, "other_engagement", "This share is for another engagement or proposal, so the update wasn't sent through it. Nothing was changed.");
      const prior = (await tx.query<{ revision: number; at: string | Date; content_hash: string | null }>("select revision, at, content_hash from stratovell_connector_events where grant_id = $1 and idempotency_key = $2", [grant_id, idempotency_key])).rows[0];
      if (prior && prior.content_hash === hash) return json({ updated: true, duplicate: true, revision: Number(prior.revision), latestRevision: latest, sharedAt: iso(prior.at), contentHash: hash });
      if (prior) return refuse(409, "key_conflict", "This request key was already used for different content. Nothing was changed. Share the update again as a new request.");
      if (base_revision !== latest)
        return refuse(409, "stale_base", `This share already has a newer update (update ${latest}) than the one this page was based on. Nothing was changed. Reload the share's latest state, check your changes and share again.`, { revision: latest });
      const revision = latest + 1;
      await tx.query("update stratovell_connector_grants set inputs = $1, engagement = $2, calls = $3, draft = null, draft_revision = null, revision = $4 where id = $5 and owner_hash = $6 and origin is not distinct from $7", [
        JSON.stringify(sealJson(c.ring, v.inputs, grant_id, "inputs")),
        JSON.stringify(sealJson(c.ring, next, grant_id, "engagement")),
        JSON.stringify(sealJson(c.ring, [], grant_id, "calls")),
        revision,
        grant_id,
        owner,
        at,
      ]);
      await addEvent(tx, grant_id, { revision, kind: "updated", at: now, key: idempotency_key, hash });
      return json({ updated: true, revision, sharedAt: now.toISOString(), contentHash: hash });
    });
  }
  if (action === "revoke") {
    const gone = (await c.sql.query("delete from stratovell_connector_grants where id = $1 and owner_hash = $2 and origin is not distinct from $3 returning id", [grant_id, owner, at])).rows.length;
    return json({ stopped: gone === 1, stoppedAt: gone === 1 ? now.toISOString() : null });
  }
  const row = (
    await c.sql.query<{ draft: Sealed | string | null; engagement: Sealed | string; inputs: Sealed | string; expires_at: string | Date } & GrantRevision>(
      `select g.draft, g.engagement, g.inputs, g.expires_at, (g.draft is not null) as has_draft, g.revision, g.revision_mode, g.draft_revision, ${EVENTS_OF_G} from stratovell_connector_grants g where g.id = $1 and g.owner_hash = $2 and g.origin is not distinct from $3`,
      [grant_id, owner, at]
    )
  ).rows[0];
  if (!row) return refuse(404, "share_ended", ENDED);
  const draft = openJson(c.ring, parsed(row.draft), grant_id, "draft");
  const engagement = openJson<AgentContext>(c.ring, parsed(row.engagement), grant_id, "engagement");
  // Codex's review of 54743d3 (finding 1): the share's own labels, so the browser reads the draft and its question in
  // the share's terms, whatever the workspace's order is now. Share-scoped IDs and labels only.
  const inputs = openJson<Inputs>(c.ring, parsed(row.inputs), grant_id, "inputs");
  const { revision, decision, draftProvenance } = revisionView(row);
  return json({ result: draft, engagement, expiresAt: iso(row.expires_at), ...(inputs ? { index: shareIndex(inputs) } : {}), revision, decision, draftProvenance });
}

// --- MCP (Streamable HTTP, JSON responses) -------------------------------------------------------------------------

type Rpc = { jsonrpc?: string; id?: string | number | null; method?: string; params?: Record<string, unknown> };
const rpcResult = (id: Rpc["id"], result: unknown) => ({ jsonrpc: "2.0", id: id ?? null, result });
const rpcError = (id: Rpc["id"], code: number, message: string) => ({ jsonrpc: "2.0", id: id ?? null, error: { code, message } });

export const CONNECTOR_INSTRUCTIONS = `Stratovell (Use in Claude): the advisor shared one engagement's minimum analysis inputs from Stratovell, with names and private notes removed. Help them prepare an allocation proposal with these tools.
${ALLOCATION_TASK_TEXT}
Each get_portfolio_overview and get_scope_overview result ends with the share's revision: set share_revision to it when you call propose_allocation. If the advisor shares an update, read both again before deciding.
When propose_allocation succeeds, the draft waits in Stratovell: tell the advisor to open Stratovell AI in the browser they shared from to review it, add what they choose and approve it before any proposal is issued. Nothing is added, approved or issued from this conversation.`;

/** The connector's propose_allocation asks for the revision analyzed; the web path's tool definition is unchanged. */
function withShareRevision(schema: (typeof CONNECTOR_TOOLS)[number]["input_schema"]) {
  const properties = { ...((schema.properties as Record<string, unknown> | undefined) ?? {}), share_revision: { type: "integer", minimum: 1, description: "The Stratovell share revision reported with the get_portfolio_overview and get_scope_overview results this decision is based on." } };
  return { ...schema, properties, required: [...(schema.required ?? []), "share_revision"] };
}

function unauthorized(origin: string, description: string) {
  return new Response(JSON.stringify({ error: "invalid_token", error_description: description }), {
    status: 401,
    headers: { "content-type": "application/json", ...NO_STORE, ...CORS, "www-authenticate": `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource", error="invalid_token", error_description="${description}"` },
  });
}

export async function handleMcp(req: Request, deps: ConnectorDeps = defaultConnectorDeps()): Promise<Response> {
  const c = await contextOf(deps, req);
  if (!c.ok) return json({ error: c.error }, c.status, CORS);
  const auth = req.headers.get("authorization") ?? "";
  const token = /^Bearer ([A-Za-z0-9_-]{20,200})$/.exec(auth)?.[1];
  if (!token) return unauthorized(c.origin, "Connect Stratovell in Claude first.");
  const now = deps.now();
  // Only an access token issued at this address, for a share of this address.
  const t = (
    await c.sql.query<{ grant_id: string }>(
      "select t.grant_id from stratovell_connector_tokens t join stratovell_connector_grants g on g.id = t.grant_id where t.token_hash = $1 and t.kind = 'access' and t.expires_at > $2 and g.origin is not distinct from $3",
      [hashAt(c, token), now.toISOString(), c.grantOrigin]
    )
  ).rows[0];
  if (!t) return unauthorized(c.origin, "The access token is invalid or expired, or the share was stopped.");
  const read = await readBodyLimited(req, MCP_MAX_BODY_BYTES);
  if (!read.ok) return json(rpcError(null, -32700, "The request is too large or unreadable."), 400, CORS);
  let body: Rpc | Rpc[];
  try {
    body = JSON.parse(read.text);
  } catch {
    return json(rpcError(null, -32700, "Parse error."), 400, CORS);
  }
  const messages = Array.isArray(body) ? body : [body];
  const out: unknown[] = [];
  for (const m of messages) {
    if (m.id === undefined || m.id === null) continue; // notifications (initialized, cancelled) need no answer
    out.push(await answer(c, t.grant_id, m, now));
  }
  if (out.length === 0) return new Response(null, { status: 202, headers: { ...NO_STORE, ...CORS } });
  return json(Array.isArray(body) ? out : out[0], 200, CORS);
}

async function answer(c: Ctx, grantId: string, m: Rpc, now: Date): Promise<unknown> {
  switch (m.method) {
    case "initialize": {
      const asked = typeof m.params?.protocolVersion === "string" ? m.params.protocolVersion : "";
      return rpcResult(m.id, {
        protocolVersion: PROTOCOL_VERSIONS.includes(asked) ? asked : PROTOCOL_VERSIONS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "stratovell", title: "Stratovell", version: "1.0.0" },
        instructions: CONNECTOR_INSTRUCTIONS,
      });
    }
    case "ping":
      return rpcResult(m.id, {});
    case "tools/list":
      return rpcResult(m.id, {
        tools: CONNECTOR_TOOLS.map((t) => ({ name: t.name, description: t.description, inputSchema: t.name === "propose_allocation" ? withShareRevision(t.input_schema) : t.input_schema, annotations: { readOnlyHint: t.name !== "propose_allocation", openWorldHint: t.name === "resolve_security" } })),
      });
    case "tools/call": {
      const name = typeof m.params?.name === "string" ? m.params.name : "";
      const raw = (m.params?.arguments ?? {}) as unknown;
      // share_revision belongs to the connector, not to the tools: it is checked here and never recorded or replayed.
      const named = !!raw && typeof raw === "object" && !Array.isArray(raw) && Object.hasOwn(raw, "share_revision");
      const { share_revision: claimed, ...rest } = named ? (raw as Record<string, unknown>) : {};
      const args = named ? rest : raw;
      // PR 6c-1: a candidate is looked up before the share's row is locked, so no network call holds it; the call then
      // runs in the transaction below and records the answer with it (a repeated identifier uses the recorded answer).
      let resolution: CandidateResolution | null = null;
      if (name === "resolve_security") {
        const g0 = (await c.sql.query<{ inputs: Sealed | string; calls: Sealed | string; created_at: string | Date; expires_at: string | Date }>("select inputs, calls, created_at, expires_at from stratovell_connector_grants where id = $1", [grantId])).rows[0];
        const inputs0 = g0 && new Date(g0.expires_at) > now ? openJson<Inputs>(c.ring, parsed(g0.inputs), grantId, "inputs") : null;
        const calls0 = inputs0 ? openJson<RecordedCall[]>(c.ring, parsed(g0!.calls), grantId, "calls") : null;
        if (inputs0 && calls0 && calls0.length < MAX_CONNECTOR_CALLS) resolution = await prepareToolCall(replay(inputs0, calls0, new Date(g0!.created_at)), name, args, c.resolver);
      }
      return c.sql.transaction(async (tx) => {
        await asRevisionAware(tx);
        // One call at a time per share: the row is locked while the call runs and its record is saved.
        const g = (
          await tx.query<{ inputs: Sealed | string; calls: Sealed | string; draft: Sealed | string | null; engagement: AgentContext | string; redirect_uri: string; created_at: string | Date; expires_at: string | Date; revision: number; draft_revision: number | null }>(
            "select inputs, calls, draft, engagement, redirect_uri, created_at, expires_at, revision, draft_revision from stratovell_connector_grants where id = $1 for update",
            [grantId]
          )
        ).rows[0];
        if (!g || new Date(g.expires_at) <= now) return rpcResult(m.id, { content: [{ type: "text", text: "This share was stopped or has expired. Ask the advisor to share the engagement again from Stratovell." }], isError: true });
        const inputs = openJson<Inputs>(c.ring, parsed(g.inputs), grantId, "inputs");
        const calls = openJson<RecordedCall[]>(c.ring, parsed(g.calls), grantId, "calls");
        if (!inputs || !calls) return rpcError(m.id, -32603, "Stratovell couldn't read this share. Ask the advisor to share it again.");
        const revision = Number(g.revision);
        // Task 4: a decision is accepted only for the share's current revision, and only when the client brief and the
        // investment scope were both read through the share at that revision. Codex's review of 260fbd0, finding 1: the
        // server requires the revision on every share, whatever the caller sends (an older conversation's tools, a
        // direct call, another protocol version): a decision naming none is refused, never saved. A share's one draft
        // (a historical one included) is never replaced: the advisor shares an update first. A refusal records an
        // event and no call, so it doesn't use up the share's one decision.
        if (name === "propose_allocation") {
          // PR 6a: an identical retry (the same arguments, by content hash) of the decision saved for this revision
          // returns that decision's result again. Nothing is saved or recorded, and no event is added; a different
          // decision is still refused below.
          if (named && claimed === revision && g.draft != null && g.draft_revision != null && Number(g.draft_revision) === revision) {
            const key = contentHash(args);
            if (calls.some((x) => x.name === "propose_allocation" && x.revision === revision && contentHash(x.arguments) === key)) {
              const again = callTool(inputs, calls, name, args, new Date(g.created_at), { matchedRetry: true });
              if (!again.isError) return rpcResult(m.id, { content: [{ type: "text", text: again.text }, { type: "text", text: savedNote(c, grantId) }], isError: false });
            }
          }
          const read = (tool: string) => calls.some((x) => x.name === tool && x.revision === revision);
          const refusal = !named
            ? { detail: "missing", text: missingRevision(revision) }
            : !Number.isInteger(claimed) || (claimed as number) < 1
              ? { detail: "invalid", text: invalidRevision(revision) }
              : claimed !== revision
                ? { detail: "stale", text: staleDecision(claimed as number, revision) }
                : g.draft != null
                  ? { detail: "already_decided", text: alreadyDecided(revision) }
                  : !READS.every(read)
                    ? { detail: "unverified", text: unverifiedDecision(revision) }
                    : null;
          if (refusal) {
            await addEvent(tx, grantId, { revision, kind: "refused", at: now, detail: refusal.detail });
            return rpcResult(m.id, { content: [{ type: "text", text: refusal.text }], isError: true });
          }
        }
        // The grant's own clock, so every replay reads the inputs as they were shared.
        const r = callTool(inputs, calls, name, args, new Date(g.created_at), { resolution });
        const content: { type: "text"; text: string }[] = [{ type: "text", text: r.text }];
        if (r.record) await tx.query("update stratovell_connector_grants set calls = $1 where id = $2", [JSON.stringify(sealJson(c.ring, [...calls, { name, arguments: args, revision, v: 2 as const, ...(r.resolution ? { resolution: r.resolution } : {}) }], grantId, "calls")), grantId]);
        if (!r.isError && (NOTED as readonly string[]).includes(name)) {
          content.push({ type: "text", text: revisionNote(revision) });
          if (name === "get_portfolio_overview")
            await tx.query(
              "insert into stratovell_connector_events (grant_id, revision, kind, at) select $1, $2, 'retrieved', $3 where not exists (select 1 from stratovell_connector_events where grant_id = $1 and revision = $2 and kind = 'retrieved')",
              [grantId, revision, now.toISOString()]
            );
        }
        if (r.decided) {
          const engagement = openJson<AgentContext>(c.ring, parsed(g.engagement as unknown as Sealed | string), grantId, "engagement");
          if (!engagement) return rpcError(m.id, -32603, "Stratovell couldn't read this share. Ask the advisor to share it again.");
          const result = connectorResult(r.ctx, { claude: isClaudeCallback(g.redirect_uri), engagement });
          await tx.query("update stratovell_connector_grants set draft = $1, draft_revision = $2 where id = $3", [JSON.stringify(sealJson(c.ring, result, grantId, "draft")), revision, grantId]);
          // The review of 47512c3: the event records whether Claude asked a question or returned a proposal.
          await addEvent(tx, grantId, { revision, kind: "decided", at: now, verified: true, detail: result.allocation?.outcome === "ask" ? "question" : "proposal" });
          content.push({ type: "text", text: savedNote(c, grantId) });
        }
        return rpcResult(m.id, { content, isError: r.isError });
      });
    }
    default:
      return rpcError(m.id, -32601, `Method not found: ${m.method ?? "(none)"}`);
  }
}

/** What a share's tool context looks like now (tests and diagnostics). */
export { replay as replayShare };
