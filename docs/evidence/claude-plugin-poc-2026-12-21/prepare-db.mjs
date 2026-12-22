// Creates an isolated PGlite database for the local connector check and applies every migration.
// usage: node docs/evidence/claude-plugin-poc-2026-12-21/prepare-db.mjs <empty folder>   (run from the repository root)
import { createJiti } from "jiti";
const dir = process.argv[2];
if (!dir) throw new Error("usage: prepare-db.mjs <folder>");
const jiti = createJiti(import.meta.url, { alias: { "@": new URL("../../../src", import.meta.url).pathname } });
const { sqlFor, migrate } = await jiti.import("../../../src/server/hosted/db.ts");
const sql = await sqlFor(`pglite:${dir}`);
console.log("Applied:", (await migrate(sql)).join(", ") || "nothing new");
process.exit(0);
