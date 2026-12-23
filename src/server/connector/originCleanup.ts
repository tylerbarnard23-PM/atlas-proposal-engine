import type { Sql } from "../hosted/db";

// Dual-domain rollback procedure (docs/roadmap/DUAL_DOMAIN_CONNECTOR.md). After a rollback to code that knows one
// address, a share made at another address is inert (its codes and tokens are hashed with that address, which the
// older code never does) and expires within 24 hours. This removes such shares sooner: grants with a recorded origin,
// optionally one origin only; their codes, tokens, events and drafts go with them (cascade). A legacy share (no
// recorded origin) is never touched. Counts only: nothing identifying is read or reported.

export interface CleanupResult {
  applied: boolean;
  grants: number;
  codes: number;
  tokens: number;
}

const ORIGIN = /^https?:\/\/[a-z0-9.-]+(:[0-9]{1,5})?$/;

export async function originCleanup(sql: Sql, o: { apply: boolean; origin?: string }): Promise<CleanupResult> {
  if (o.origin !== undefined && !ORIGIN.test(o.origin)) throw new Error("Name the address as an exact origin, such as https://stratovell.vercel.app.");
  const where = o.origin === undefined ? "g.origin is not null" : "g.origin = $1";
  const args = o.origin === undefined ? [] : [o.origin];
  const n = async (table: string) => Number((await sql.query<{ n: number }>(`select count(*)::int as n from ${table} x join stratovell_connector_grants g on g.id = x.grant_id where ${where}`, args)).rows[0].n);
  const counts = {
    grants: Number((await sql.query<{ n: number }>(`select count(*)::int as n from stratovell_connector_grants g where ${where}`, args)).rows[0].n),
    codes: await n("stratovell_connector_codes"),
    tokens: await n("stratovell_connector_tokens"),
  };
  if (!o.apply) return { applied: false, ...counts };
  return sql.transaction(async (tx) => {
    const gone = (await tx.query(`delete from stratovell_connector_grants g where ${where} returning g.id`, args)).rows.length;
    return { applied: true, ...counts, grants: gone };
  });
}
