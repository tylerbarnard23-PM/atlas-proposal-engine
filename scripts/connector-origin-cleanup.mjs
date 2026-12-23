// Dual-domain rollback procedure (docs/roadmap/DUAL_DOMAIN_CONNECTOR.md): removes the connector shares made at a
// non-legacy address, with their codes, tokens, events and drafts. A dry run unless --apply is given:
//   DATABASE_URL=postgres://… npm run connector:origin-cleanup -- [--origin https://stratovell.vercel.app] [--apply]
// It prints counts only, never the connection string or any data. Legacy (Atlas) shares are never touched.
import { pgSql } from "../src/server/hosted/db.ts";
import { originCleanup } from "../src/server/connector/originCleanup.ts";

const url = process.env.DATABASE_URL ?? "";
if (!/^postgres(ql)?:\/\//.test(url)) {
  console.error("Set DATABASE_URL to the Postgres connection string (postgres://…).");
  process.exit(1);
}
const args = process.argv.slice(2);
const at = args.indexOf("--origin");
const origin = at >= 0 ? args[at + 1] : undefined;
const apply = args.includes("--apply");
const sql = await pgSql(url);
try {
  const r = await originCleanup(sql, { apply, ...(origin ? { origin } : {}) });
  const what = `${r.grants} share(s), ${r.codes} code(s), ${r.tokens} token(s)${origin ? ` at ${origin}` : " at non-legacy addresses"}`;
  console.log(r.applied ? `Removed ${what}.` : `Dry run: would remove ${what}. Run again with --apply to remove them.`);
} catch (err) {
  console.error(`Cleanup failed: ${err instanceof Error ? err.message.split("\n")[0] : "unknown error"}`);
  process.exitCode = 1;
} finally {
  await sql.end();
}
