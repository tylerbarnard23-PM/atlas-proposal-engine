// Private UAT 0.1.3 -> 0.1.4 (#119): read-only checks of one desktop build folder (dist-desktop/<version>).
//
//   node desktop/uat/static-check.mjs --build <dist-desktop/version> --version 0.1.4 --commit <sha> --out <file.json>
//     [--expect-text <text>]... [--absent-text <text>]... [--recorded-sha256 <hex>]
//
// It reads files only: nothing is installed or launched. --expect-text / --absent-text look for a text in the local
// service's compiled code (its apostrophes may be escaped). --recorded-sha256 compares the installer with a hash
// recorded earlier; a mismatch is reported, never assumed away (the builds may not be reproducible).

import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, lstatSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, relative, resolve } from "node:path";

const require = createRequire(import.meta.url);
const argv = process.argv.slice(2);
const one = (name) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 ? argv[i + 1] : undefined;
};
const many = (name) => argv.flatMap((a, i) => (a === `--${name}` ? [argv[i + 1]] : []));
const build = resolve(one("build") ?? "");
const version = one("version");
const commit = one("commit");
const out = one("out");
if (!one("build") || !version || !commit || !out) throw new Error("Usage: --build <dir> --version <v> --commit <sha> --out <file.json>");

const checks = [];
const check = (name, pass, detail = "") => {
  checks.push({ name, pass: !!pass, detail: String(detail) });
  console.log(`${pass ? "PASS" : "FAIL"}  ${name}${detail ? `: ${detail}` : ""}`);
};
const sha256 = (file) => createHash("sha256").update(readFileSync(file)).digest("hex");
const walk = (dir, visit) => {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    const st = lstatSync(p);
    visit(p, st);
    if (st.isDirectory() && !st.isSymbolicLink()) walk(p, visit);
  }
};

// 1. The installer.
const installerName = `Stratovell-Setup-${version}-x64-unsigned-UAT.exe`;
const installer = join(build, installerName);
check("installer present", existsSync(installer), installerName);
const installerSha = existsSync(installer) ? sha256(installer) : null;
const installerSize = existsSync(installer) ? statSync(installer).size : null;
check("installer recorded", installerSha !== null, `${installerSize} bytes, SHA-256 ${installerSha}`);
const recorded = one("recorded-sha256");
const matchesRecorded = recorded ? installerSha === recorded.toLowerCase() : null;
if (recorded) console.log(`INFO  installer ${matchesRecorded ? "matches" : "does not match"} the recorded SHA-256 ${recorded} (not a pass/fail check)`);

// 2. The unpacked application and its build record.
const unpacked = join(build, "win-unpacked");
const exe = join(unpacked, "Stratovell.exe");
check("unpacked application present", existsSync(exe), relative(build, exe));
const asarFile = join(unpacked, "resources", "app.asar");
let info = null;
let appPkg = null;
try {
  const asar = require("@electron/asar");
  info = JSON.parse(asar.extractFile(asarFile, "build-info.json").toString("utf8"));
  appPkg = JSON.parse(asar.extractFile(asarFile, "package.json").toString("utf8"));
  const listed = asar.listPackage(asarFile).map((p) => p.replace(/\\/g, "/"));
  check("app archive holds main.js and preload.js", listed.includes("/main.js") && listed.includes("/preload.js"));
} catch (err) {
  check("app archive readable", false, err.message);
}
check("build record version", info?.version === version, info?.version);
check("build record commit is the clean source", info?.commit === commit, info?.commit);
check("build record says unsigned private UAT", info?.signing === "unsigned private UAT build", info?.signing);
check("app package version", appPkg?.version === version, appPkg?.version);

// 3. The local service.
const server = join(unpacked, "resources", "server");
for (const need of ["server.js", "stratovell-server.js", join(".next-desktop", "BUILD_ID"), join("node_modules", "next", "package.json")]) check(`local service has ${need.replace(/\\/g, "/")}`, existsSync(join(server, need)));
const napi = join(server, "node_modules", "@napi-rs");
check("Windows credential-store module shipped", existsSync(napi) && readdirSync(napi).some((n) => n.startsWith("keyring") && n.includes("win32-x64")));

// 4. Nothing that must not ship, and no links.
const forbidden = [
  [/(^|\/)\.env(\.[^/]*)?$/, "environment file"],
  [/(^|\/)\.(git|claude|vercel|atlas-local)(\/|$)/, "local or repository data"],
  [/(^|\/)tests\/fixtures\/private(\/|$)/, "private fixture"],
  [/(^|\/)(REPORT|CLAUDE_HANDOFF[^/]*)\.md$/, "report or handoff"],
  [/(^|\/)(agent-eval-reports|evidence|scratchpad)(\/|$)/, "evaluation or scratch material"],
  [/\.(pem|p12|pfx|key)$/, "key or certificate"],
  [/(^|\/)(live-session|connection|pairing)\.json$/, "local connection state"],
];
const problems = [];
let files = 0;
walk(unpacked, (p, st) => {
  const rel = relative(unpacked, p).replace(/\\/g, "/");
  if (st.isSymbolicLink()) problems.push(`link: ${rel}`);
  else if (st.isFile()) files++;
  for (const [re, what] of forbidden) if (re.test(rel)) problems.push(`${what}: ${rel}`);
});
check("no excluded material or links", problems.length === 0, problems.length ? problems.slice(0, 10).join("; ") : `${files} files`);

// 5. Texts in the local service's compiled code.
const pattern = (text) => new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/'/g, "(?:'|\\\\'|\\\\u0027|&#x27;|&#39;|\u2019)"));
const compiled = [];
const compiledRoot = join(server, ".next-desktop");
if (existsSync(compiledRoot)) walk(compiledRoot, (p, st) => st.isFile() && p.endsWith(".js") && compiled.push(p));
const found = (text) => compiled.some((f) => pattern(text).test(readFileSync(f, "utf8")));
for (const t of many("expect-text")) check(`compiled code contains "${t}"`, found(t));
for (const t of many("absent-text")) check(`compiled code doesn't contain "${t}"`, !found(t));

// 6. Signing: unsigned is expected for private UAT.
if (process.platform === "win32") {
  for (const f of [installer, exe]) {
    if (!existsSync(f)) continue;
    const status = execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", `(Get-AuthenticodeSignature -LiteralPath '${f.replace(/'/g, "''")}').Status`], { encoding: "utf8" }).trim();
    check(`${relative(build, f)} is unsigned`, status === "NotSigned", status);
  }
} else console.log("INFO  signing not checked (not Windows)");

const failed = checks.filter((c) => !c.pass).length;
writeFileSync(out, JSON.stringify({ build, version, commit, installer: installerName, installerSize, installerSha256: installerSha, recordedSha256: recorded ?? null, matchesRecorded, passed: checks.length - failed, failed, checks }, null, 2) + "\n");
console.log(`\n${checks.length - failed} of ${checks.length} static checks passed for ${version}.`);
if (failed) process.exitCode = 1;
