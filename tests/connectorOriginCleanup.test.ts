import { describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { migrate, pgliteSql } from "@/server/hosted/db";

// Dual-domain rollback procedure (docs/roadmap/DUAL_DOMAIN_CONNECTOR.md): after a rollback, shares made at a
// non-legacy address are inert and expire within 24 hours; the optional cleanup removes them sooner. It reports
// counts only, changes nothing unless asked to, and never touches a legacy (null-origin) share.

async function seeded() {
  const db = new PGlite();
  const sql = pgliteSql(db as never);
  await migrate(sql);
  const now = "2026-12-23T12:00:00Z";
  const later = "2026-12-24T12:00:00Z";
  await sql.query("insert into stratovell_connector_clients (client_id, client_name, redirect_uris, created_at) values ('mcp_x', 'Claude', '[]', $1)", [now]);
  for (const [id, origin] of [["grant_legacy", null], ["grant_new", "https://stratovell.test"], ["grant_other", "https://other.test"]] as const) {
    await sql.query(
      "insert into stratovell_connector_grants (id, owner_hash, client_id, redirect_uri, engagement, inputs, created_at, expires_at, origin) values ($1, 'h', 'mcp_x', 'cb', '{}', '{}', $2, $3, $4)",
      [id, now, later, origin]
    );
    await sql.query("insert into stratovell_connector_tokens (token_hash, grant_id, kind, expires_at) values ($1, $2, 'access', $3)", [`t_${id}`, id, later]);
    await sql.query("insert into stratovell_connector_codes (code_hash, grant_id, client_id, redirect_uri, code_challenge, expires_at) values ($1, $2, 'mcp_x', 'cb', 'c', $3)", [`c_${id}`, id, later]);
  }
  return { db, sql };
}

describe("rollback cleanup of non-legacy shares", () => {
  it("is a dry run by default: it counts and changes nothing", async () => {
    const { db, sql } = await seeded();
    const { originCleanup } = await import("@/server/connector/originCleanup");
    expect(await originCleanup(sql, { apply: false })).toEqual({ applied: false, grants: 2, codes: 2, tokens: 2 });
    expect((await sql.query("select id from stratovell_connector_grants")).rows).toHaveLength(3);
    await db.close();
  });

  it("with apply, deletes only non-legacy shares, with their codes and tokens; one address can be named", async () => {
    const { db, sql } = await seeded();
    const { originCleanup } = await import("@/server/connector/originCleanup");
    expect(await originCleanup(sql, { apply: true, origin: "https://stratovell.test" })).toEqual({ applied: true, grants: 1, codes: 1, tokens: 1 });
    expect((await sql.query<{ id: string }>("select id from stratovell_connector_grants order by id")).rows.map((r) => r.id)).toEqual(["grant_legacy", "grant_other"]);
    expect(await originCleanup(sql, { apply: true })).toEqual({ applied: true, grants: 1, codes: 1, tokens: 1 });
    expect((await sql.query<{ id: string }>("select id from stratovell_connector_grants")).rows.map((r) => r.id)).toEqual(["grant_legacy"]);
    expect((await sql.query("select 1 from stratovell_connector_tokens")).rows).toHaveLength(1);
    expect((await sql.query("select 1 from stratovell_connector_codes")).rows).toHaveLength(1);
    await expect(originCleanup(sql, { apply: true, origin: "not an origin" })).rejects.toThrow();
    await db.close();
  });
});
