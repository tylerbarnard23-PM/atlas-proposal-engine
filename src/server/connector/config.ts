import { credentialKeysProblem, isLocalHostname, onVercel, type Env } from "@/server/hosted/config";
import { sha256 } from "@/server/hosted/crypto";

// #123: whether this server offers "Use in Claude" (the remote MCP connector), and how. Everything fails closed: the
// connector is off unless it is switched on and its storage, encryption keys and public origin are all in place.

/** Claude's own OAuth callbacks for custom connectors on the web. Only these are accepted on a public site. */
export const CLAUDE_CALLBACKS = ["https://claude.ai/api/mcp/auth_callback", "https://claude.com/api/mcp/auth_callback"] as const;

export interface ConnectorConfig {
  /**
   * The legacy origin (STRATOVELL_PUBLIC_ORIGIN). A share with no recorded origin belongs to it, and its codes and
   * tokens are stored as plain SHA-256 hashes, exactly as before the dual-domain change.
   */
  origin: string;
  /**
   * Dual-domain migration: every address this connector answers at, primary first (STRATOVELL_PUBLIC_ORIGINS, or just
   * the legacy origin when that is unset). A connection belongs to the one address its share was approved at.
   */
  origins: string[];
  /** A local *.localhost check off Vercel: PGlite and a loopback test client are accepted only here. */
  local: boolean;
  databaseUrl: string;
}

/** At most this many addresses: the migration needs two; a little room for a later move, never a wildcard. */
export const MAX_ORIGINS = 4;
const HOST = /^[a-z0-9.-]+(:[0-9]{1,5})?$/;

/** An exact origin, or null: a scheme and host (and port) only, with no path, query, credentials or wildcard. */
function exactOrigin(raw: string, env: Env): { origin: string; local: boolean } | null {
  try {
    const text = raw.trim();
    const u = new URL(text);
    if (u.username || u.password || u.search || u.hash || u.pathname !== "/" || !HOST.test(u.host)) return null;
    if (text.replace(/\/$/, "").toLowerCase() !== u.origin) return null;
    const local = isLocalHostname(u.hostname) && !onVercel(env);
    if (!(u.protocol === "https:" || (u.protocol === "http:" && local))) return null;
    return { origin: u.origin, local };
  } catch {
    return null;
  }
}

export function connectorReadiness(env: Env): { ok: true; config: ConnectorConfig } | { ok: false; reasons: string[] } {
  const reasons: string[] = [];
  if (env.STRATOVELL_CONNECTOR !== "1") reasons.push("STRATOVELL_CONNECTOR isn't 1: Use in Claude is switched off.");
  const legacy = exactOrigin(env.STRATOVELL_PUBLIC_ORIGIN ?? "", env);
  if (!legacy) reasons.push("STRATOVELL_PUBLIC_ORIGIN must be the site's https origin (http only for a local *.localhost check).");
  let origins: string[] = legacy ? [legacy.origin] : [];
  let local = legacy?.local ?? false;
  if (env.STRATOVELL_PUBLIC_ORIGINS !== undefined) {
    const parsed = env.STRATOVELL_PUBLIC_ORIGINS.split(",").map((o) => exactOrigin(o, env));
    const list = parsed.flatMap((o) => (o ? [o.origin] : []));
    if (parsed.length === 0 || parsed.some((o) => !o) || new Set(list).size !== list.length || list.length > MAX_ORIGINS || (legacy && !list.includes(legacy.origin)))
      reasons.push(`STRATOVELL_PUBLIC_ORIGINS must list up to ${MAX_ORIGINS} exact https origins, without duplicates, including STRATOVELL_PUBLIC_ORIGIN.`);
    else {
      origins = list;
      local = parsed.every((o) => o!.local);
    }
  }
  const db = env.DATABASE_URL ?? "";
  if (!/^postgres(ql)?:\/\//.test(db) && !(db.startsWith("pglite:") && local)) reasons.push("DATABASE_URL must be a Postgres connection string (pglite: only for a local *.localhost check).");
  const keys = credentialKeysProblem(env.STRATOVELL_CREDENTIAL_KEYS);
  if (keys) reasons.push(keys);
  return reasons.length ? { ok: false, reasons } : { ok: true, config: { origin: legacy!.origin, origins, local, databaseUrl: db } };
}

/**
 * The address a request is for: the allowlisted origin whose host is the request's own Host header (the request URL's
 * host when there is none). Forwarded headers, the Origin header and the body never choose it. null: not one of ours.
 * With one address configured, it is always that address, whatever the host (the behavior before dual domains).
 */
export function requestOrigin(req: Request | null | undefined, cfg: Pick<ConnectorConfig, "origins">): string | null {
  if (cfg.origins.length === 1) return cfg.origins[0];
  if (!req) return null;
  let host = req.headers.get("host");
  if (host === null) {
    try {
      host = new URL(req.url).host;
    } catch {
      return null;
    }
  }
  host = host.trim().toLowerCase();
  if (!HOST.test(host)) return null;
  for (const o of cfg.origins) {
    const u = new URL(o);
    const port = u.protocol === "https:" ? ":443" : ":80";
    if (host === u.host || host === `${u.host}${port}`) return o;
  }
  return null;
}

/** What a grant records as its address: null for the legacy origin (as every share before dual domains). */
export const grantOrigin = (origin: string, cfg: Pick<ConnectorConfig, "origin">) => (origin === cfg.origin ? null : origin);

/**
 * How a code, token or owner key is stored for an address. The legacy origin keeps plain SHA-256, so existing
 * connections are untouched. Any other address binds the secret to it and stores the result behind an `o1:` prefix.
 * The released code looks every input up by its plain SHA-256, always 64 lowercase hex, so no input it is sent (the
 * address and a newline put in front of the secret included; Codex P1 on #182) can match a credential issued there:
 * rollback-safe by construction. Origins never contain a newline, so two addresses never share a stored value.
 */
export const credentialHash = (secret: string, origin: string, cfg: Pick<ConnectorConfig, "origin">) => (origin === cfg.origin ? sha256(secret) : `o1:${sha256(`${origin}\n${secret}`)}`);

const clientTag = (origin: string, id: string) => sha256(`stratovell-client\n${origin}\n${id}`).slice(0, 12);
/** A dynamically registered client's id: the legacy form at the legacy origin, bound to the address anywhere else. */
export const clientIdFor = (random: string, origin: string, cfg: Pick<ConnectorConfig, "origin">) => (origin === cfg.origin ? `mcp_${random}` : `mcp_${random}.${clientTag(origin, random)}`);
/** Whether a client id was registered at this address (a consistency check; clients carry no authority by themselves). */
export function clientBelongs(clientId: string, origin: string, cfg: Pick<ConnectorConfig, "origin">): boolean {
  const m = /^mcp_([A-Za-z0-9_-]+)(?:\.([0-9a-f]{12}))?$/.exec(clientId);
  if (!m) return false;
  return origin === cfg.origin ? m[2] === undefined : m[2] === clientTag(origin, m[1]);
}

/** Whether a client may register this redirect URI: Claude's callbacks; a loopback address only on a local check. */
export function redirectAllowed(uri: unknown, cfg: Pick<ConnectorConfig, "local">): uri is string {
  if (typeof uri !== "string" || uri.length > 500) return false;
  if ((CLAUDE_CALLBACKS as readonly string[]).includes(uri)) return true;
  if (!cfg.local) return false;
  try {
    const u = new URL(uri);
    return u.protocol === "http:" && (u.hostname === "127.0.0.1" || u.hostname === "localhost") && !u.username && !u.password && !u.hash;
  } catch {
    return false;
  }
}

/** Whether drafts returned through this redirect URI are Claude's (the code could only be delivered to Claude). */
export const isClaudeCallback = (uri: string) => (CLAUDE_CALLBACKS as readonly string[]).includes(uri);
