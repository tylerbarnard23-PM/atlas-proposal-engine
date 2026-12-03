import { credentialKeysProblem, isLocalHostname, onVercel, type Env } from "@/server/hosted/config";

// #123: whether this server offers "Use in Claude" (the remote MCP connector), and how. Everything fails closed: the
// connector is off unless it is switched on and its storage, encryption keys and public origin are all in place.

/** Claude's own OAuth callbacks for custom connectors on the web. Only these are accepted on a public site. */
export const CLAUDE_CALLBACKS = ["https://claude.ai/api/mcp/auth_callback", "https://claude.com/api/mcp/auth_callback"] as const;

export interface ConnectorConfig {
  /** The site's origin; the MCP endpoint is `${origin}/api/mcp`. */
  origin: string;
  /** A local *.localhost check off Vercel: PGlite and a loopback test client are accepted only here. */
  local: boolean;
  databaseUrl: string;
}

export function connectorReadiness(env: Env): { ok: true; config: ConnectorConfig } | { ok: false; reasons: string[] } {
  const reasons: string[] = [];
  if (env.STRATOVELL_CONNECTOR !== "1") reasons.push("STRATOVELL_CONNECTOR isn't 1: Use in Claude is switched off.");
  let origin = "";
  let local = false;
  try {
    const u = new URL(env.STRATOVELL_PUBLIC_ORIGIN ?? "");
    local = isLocalHostname(u.hostname) && !onVercel(env);
    if (!(u.protocol === "https:" || (u.protocol === "http:" && local))) throw new Error("insecure");
    origin = u.origin;
  } catch {
    reasons.push("STRATOVELL_PUBLIC_ORIGIN must be the site's https origin (http only for a local *.localhost check).");
  }
  const db = env.DATABASE_URL ?? "";
  if (!/^postgres(ql)?:\/\//.test(db) && !(db.startsWith("pglite:") && local)) reasons.push("DATABASE_URL must be a Postgres connection string (pglite: only for a local *.localhost check).");
  const keys = credentialKeysProblem(env.STRATOVELL_CREDENTIAL_KEYS);
  if (keys) reasons.push(keys);
  return reasons.length ? { ok: false, reasons } : { ok: true, config: { origin, local, databaseUrl: db } };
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
