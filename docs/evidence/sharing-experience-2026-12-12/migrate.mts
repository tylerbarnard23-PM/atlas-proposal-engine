import { migrate, pgSql } from "../../../src/server/hosted/db.ts";
const sql = await pgSql(process.argv[2]);
console.log("applied", await migrate(sql));
process.exit(0);
