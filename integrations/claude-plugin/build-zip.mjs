// Builds the zip to upload in Claude (Customize > Plugins > Add > Upload plugin).
// usage: node integrations/claude-plugin/build-zip.mjs [--url https://<site>/api/mcp] [--out <file.zip>]
// Without --url the zip points at the URL in stratovell/.mcp.json and is written to upload/. Nothing is sent anywhere.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { PACKAGE_DIR, packageEntries, validatePackage, zip } from "./package.mjs";

const arg = (k) => {
  const i = process.argv.indexOf(k);
  return i > 0 ? process.argv[i + 1] : undefined;
};
const url = arg("--url");
if (url !== undefined) {
  const u = new URL(url);
  if (u.protocol !== "https:" || u.pathname !== "/api/mcp" || u.search || u.hash) throw new Error("--url must be https://<site>/api/mcp");
}
const errors = validatePackage();
if (errors.length) {
  console.error(errors.join("\n"));
  process.exit(1);
}
const { version } = JSON.parse(readFileSync(join(PACKAGE_DIR, ".claude-plugin/plugin.json"), "utf8"));
const here = dirname(new URL(import.meta.url).pathname);
const out = arg("--out") ?? (url ? `stratovell-plugin-${version}-${new URL(url).hostname}.zip` : join(here, "upload", `stratovell-plugin-${version}.zip`));
mkdirSync(dirname(out), { recursive: true });
const entries = packageEntries({ url });
writeFileSync(out, zip(entries));
console.log(`${out}\n${entries.map((e) => `  ${e.name} (${e.data.length} bytes)`).join("\n")}`);
