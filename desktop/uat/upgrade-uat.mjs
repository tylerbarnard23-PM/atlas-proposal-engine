// Private UAT 0.1.3 -> 0.1.4 (#119, PR #120): installs 0.1.3, opens the fictional workspace it saved, upgrades to
// 0.1.4 and checks the installed application. Run only by .github/workflows/desktop-upgrade-uat.yml.
//
// WHERE IT MAY RUN: a GitHub-hosted Windows runner, nothing else. It refuses to start anywhere else, so it can never
// install or launch Stratovell on the owner's computer (the Gateway: two incidents during Electron launches, on
// 24 and 29 November 2026).
//
// HOW IT RUNS STRATOVELL: every launch is hidden (off screen, never focused), with --disable-gpu, the labelled test
// provider (no model, no API key, no Anthropic request), an explicit isolated data folder (never the default
// profile), remote debugging allowed only through STRATOVELL_E2E=1, and a watchdog that ends the process tree if a
// phase overruns. Installs are silent and per-user. A user-mode sampler lists Stratovell's TCP connections.
//
//   node desktop/uat/upgrade-uat.mjs --old-installer <exe> --old-unpacked <dir> --old-commit <sha>
//     --new-installer <exe> --new-unpacked <dir> --new-commit <sha> --fixture <workspace.json> --out <dir>
//
// Results: <out>/results.json and <out>/SUMMARY.md, plus logs, PDFs (fictional data) and the sampler's CSV.
// The exit code is 1 when any check failed. Recorded failures are not fixed here.

import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import puppeteer from "puppeteer-core";

// --- Where this may run -------------------------------------------------------------------------------------

if (process.platform !== "win32" || process.env.GITHUB_ACTIONS !== "true" || process.env.RUNNER_ENVIRONMENT !== "github-hosted") {
  console.error("Refusing to run: this harness installs and launches Stratovell, so it runs only on a GitHub-hosted Windows runner.");
  process.exit(2);
}

// --- Arguments and constants ----------------------------------------------------------------------------------

const argv = process.argv.slice(2);
const arg = (name) => {
  const i = argv.indexOf(`--${name}`);
  if (i < 0 || !argv[i + 1]) throw new Error(`Missing --${name}`);
  return argv[i + 1];
};
const OLD = { version: "0.1.3", installer: resolve(arg("old-installer")), unpacked: resolve(arg("old-unpacked")), commit: arg("old-commit") };
const NEW = { version: "0.1.4", installer: resolve(arg("new-installer")), unpacked: resolve(arg("new-unpacked")), commit: arg("new-commit") };
const FIXTURE = resolve(arg("fixture"));
const OUT = resolve(arg("out"));
const WORK = join(OUT, "work");
mkdirSync(WORK, { recursive: true });

const DEBUG_PORT = 9333;
const FIRST_LAUNCH_MS = 300_000; // the 0.1.3 run once saw a first launch take over 180 s to answer (first-run scanning)
const LAUNCH_MS = 180_000;
const PHASE_MS = 600_000;
const EXIT_MS = 60_000;
const STATUS = "Final PDF can't be issued from this version";
const BELOW_ZERO = "An investment can't go below zero";
const EXECUTABLE = "Approved actions can be carried out as entered";
const INSTALL_DIR = join(process.env.LOCALAPPDATA ?? "", "Programs", "Stratovell");
const DEFAULT_PROFILE = join(process.env.APPDATA ?? "", "Stratovell");

const fixtureText = readFileSync(FIXTURE, "utf8");
const fixture = JSON.parse(fixtureText);
const fixtureVersions = fixture.state.snapshots;
const v1 = fixtureVersions.find((s) => s.version === 1);
const v2 = fixtureVersions.find((s) => s.version === 2);
if (!v1 || !v2) throw new Error("The fixture must hold approved versions 1 and 2.");

// --- Recording ----------------------------------------------------------------------------------------------

const results = [];
let phase = "setup";
function check(name, pass, detail = "") {
  results.push({ phase, name, pass: !!pass, detail: typeof detail === "string" ? detail : JSON.stringify(detail) });
  console.log(`${pass ? "PASS" : "FAIL"}  [${phase}] ${name}${detail ? `: ${typeof detail === "string" ? detail : JSON.stringify(detail)}` : ""}`);
  return !!pass;
}
const note = (text) => {
  results.push({ phase, name: text, pass: null, detail: "" });
  console.log(`INFO  [${phase}] ${text}`);
};

// --- Files ----------------------------------------------------------------------------------------------------

const sha256 = (file) => createHash("sha256").update(readFileSync(file)).digest("hex");
function tree(dir) {
  const out = {};
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir, { recursive: true })) {
    const p = join(dir, String(name));
    if (statSync(p).isFile()) out[relative(dir, p).replace(/\\/g, "/")] = sha256(p);
  }
  return out;
}
function compareTrees(built, installed, ignore = []) {
  const a = tree(built);
  const b = tree(installed);
  const missing = Object.keys(a).filter((k) => !(k in b));
  const different = Object.keys(a).filter((k) => k in b && a[k] !== b[k]);
  const extra = Object.keys(b).filter((k) => !(k in a) && !ignore.some((re) => re.test(k)));
  return { files: Object.keys(a).length, missing, different, extra, ok: missing.length === 0 && different.length === 0 && extra.length === 0 };
}
const sameTree = (x, y) => JSON.stringify(x) === JSON.stringify(y);
/** Keys sorted at every level, so two equal records compare equal whatever order their keys were written in. */
const canonical = (v) => JSON.stringify(v, (_k, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, x[k]])) : x));

function newDataDir(name) {
  const dir = join(WORK, name);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(join(dir, "workspace"), { recursive: true });
  writeFileSync(join(dir, "workspace", "workspace.json"), fixtureText, "utf8");
  return dir;
}
const copyDataDir = (from, name) => {
  const dir = join(WORK, name);
  rmSync(dir, { recursive: true, force: true });
  cpSync(from, dir, { recursive: true });
  return dir;
};
const saveText = (name, text) => writeFileSync(join(OUT, name), text, "utf8");

// --- Processes ------------------------------------------------------------------------------------------------

function stratovellPids() {
  const r = spawnSync("tasklist", ["/FI", "IMAGENAME eq Stratovell.exe", "/FO", "CSV", "/NH"], { encoding: "utf8" });
  return (r.stdout ?? "")
    .split(/\r?\n/)
    .map((l) => l.split('","')[1])
    .filter((x) => x && /^\d+$/.test(x))
    .map(Number);
}
function killAll(reason) {
  const pids = stratovellPids();
  if (pids.length) {
    note(`watchdog: ending ${pids.length} Stratovell process(es) (${reason})`);
    spawnSync("taskkill", ["/IM", "Stratovell.exe", "/T", "/F"], { encoding: "utf8" });
  }
}
async function waitFor(fn, ms, every = 500) {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    try {
      const v = await fn();
      if (v) return v;
    } catch {
      /* not yet */
    }
    await sleep(every);
  }
  return null;
}
/** Runs a phase with a watchdog: if it overruns, every Stratovell process is ended and the phase fails. */
async function runPhase(name, fn, ms = PHASE_MS) {
  phase = name;
  console.log(`\n== ${name}`);
  let timer;
  const watchdog = new Promise((_, reject) => (timer = setTimeout(() => reject(new Error(`phase overran ${ms / 1000} s`)), ms)));
  try {
    await Promise.race([fn(), watchdog]);
  } catch (err) {
    check("phase completed", false, err.message);
  } finally {
    clearTimeout(timer);
    killAll(`end of phase ${name}`);
  }
}

function install(installer) {
  const started = Date.now();
  const r = spawnSync(installer, ["/S", "/currentuser"], { timeout: 600_000, windowsHide: true });
  return { status: r.status, error: r.error?.message ?? null, seconds: Math.round((Date.now() - started) / 1000) };
}
function installedExe() {
  const exe = join(INSTALL_DIR, "Stratovell.exe");
  return existsSync(exe) ? exe : null;
}

/** Starts Stratovell hidden, without GPU, with the test provider and the given data folder. */
function launch(exe, dataDir, label) {
  const log = join(OUT, `${label}.process.log`);
  const args = [`--stratovell-data-dir=${dataDir}`, "--stratovell-test-provider", "--stratovell-hidden-window", "--disable-gpu", `--remote-debugging-port=${DEBUG_PORT}`, `--stratovell-check-downloads=${join(OUT, "downloads")}`];
  mkdirSync(join(OUT, "downloads"), { recursive: true });
  const child = spawn(exe, args, { env: { ...process.env, STRATOVELL_E2E: "1" }, stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
  const chunks = [];
  child.stdout.on("data", (d) => chunks.push(d));
  child.stderr.on("data", (d) => chunks.push(d));
  const exited = new Promise((done) => child.once("exit", (code) => done(code)));
  child.once("exit", () => writeFileSync(log, Buffer.concat(chunks)));
  return { child, exited, started: Date.now(), dataDir, label };
}

async function connect(app, ms) {
  const answered = await waitFor(async () => (await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/version`, { signal: AbortSignal.timeout(2_000) })).ok, ms, 1_000);
  check("debugging endpoint answered", answered, `${Math.round((Date.now() - app.started) / 1000)} s after launch`);
  if (!answered) throw new Error("the debugging endpoint never answered");
  const browser = await puppeteer.connect({ browserURL: `http://127.0.0.1:${DEBUG_PORT}`, defaultViewport: null, protocolTimeout: 120_000 });
  const page = await waitFor(async () => {
    for (const p of await browser.pages()) {
      const url = p.url();
      if (/^http:\/\/127\.0\.0\.1:\d+\//.test(url) && !url.includes("/api/copilot/local/pair") && (await p.evaluate(() => typeof window.stratovellDesktop?.info === "function" && document.readyState === "complete"))) return p;
    }
    return null;
  }, ms);
  check("app window opened and paired", !!page, page ? `${page.url()} after ${Math.round((Date.now() - app.started) / 1000)} s` : "no app page");
  if (!page) throw new Error("the app window never opened");
  return { browser, page, origin: new URL(page.url()).origin };
}

/** Closes Stratovell as a person would (a close message to its window, never a forced end) and checks it shut down cleanly. */
async function closeApp(app, session) {
  await session?.browser.disconnect().catch(() => {});
  spawnSync("taskkill", ["/PID", String(app.child.pid)], { encoding: "utf8" });
  const code = await Promise.race([app.exited, sleep(EXIT_MS).then(() => "timeout")]);
  check("closed cleanly when asked", code === 0, `exit ${code}`);
  const log = join(app.dataDir, "logs", "stratovell.log");
  const text = existsSync(log) ? readFileSync(log, "utf8") : "";
  check("its log records the shutdown", text.lastIndexOf("Stratovell closed") > text.lastIndexOf(" starting ("), text.trimEnd().split(/\r?\n/).pop() ?? "no log");
  const left = await waitFor(() => stratovellPids().length === 0, 30_000);
  check("no Stratovell process left", left, stratovellPids().join(", "));
  if (existsSync(log)) cpSync(log, join(OUT, `${app.label}.stratovell.log`));
}

// --- What the app shows -------------------------------------------------------------------------------------------

const appInfo = (page) => page.evaluate(() => window.stratovellDesktop.info());
const savedVersions = async (page) => JSON.parse(await page.evaluate(() => window.stratovellDesktop.workspace.peek())).state.snapshots;

/** The page's text as written (textContent: innerText would apply the template's CSS capitals). */
async function pageText(page, url, ready) {
  await page.goto(url, { waitUntil: "load", timeout: 120_000 });
  await page.waitForFunction(ready, { timeout: 120_000 });
  return page.evaluate(() => document.body.textContent.replace(/\s+/g, " "));
}
const meetingText = (s, id) => pageText(s.page, `${s.origin}/meeting/${id}`, () => /Approved version \d+|isn't in this browser/.test(document.body.textContent));
const reviewText = (s) => pageText(s.page, `${s.origin}/review`, () => document.body.textContent.includes("fingerprint"));

/** Asks the app's own final-PDF route for a document from a version, as Review & present does. */
async function requestPdf(s, version, variant) {
  const r = await s.page.evaluate(
    async ({ snapshot, variant }) => {
      const res = await fetch(`/api/proposals/${encodeURIComponent(snapshot.inputs.proposal.id)}/generate-pdf?variant=${variant}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ snapshot, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone }),
      });
      const bytes = new Uint8Array(await res.arrayBuffer());
      if (!res.ok) return { status: res.status, body: new TextDecoder().decode(bytes) };
      let bin = "";
      for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      return { status: res.status, base64: btoa(bin) };
    },
    { snapshot: version, variant }
  );
  if (r.status !== 200) {
    let failing = [];
    try {
      failing = JSON.parse(r.body).failing ?? [];
    } catch {
      /* not JSON */
    }
    return { status: r.status, failing, error: r.body.slice(0, 500) };
  }
  const pdf = Buffer.from(r.base64, "base64");
  return { status: 200, pdf, isPdf: pdf.subarray(0, 5).toString("latin1") === "%PDF-" };
}

async function pdfPages(buffer) {
  await import("pdfjs-dist/legacy/build/pdf.worker.mjs");
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = pdfjs.getDocument({ data: new Uint8Array(buffer), disableAutoFetch: true, useSystemFonts: false });
  try {
    const doc = await task.promise;
    const pages = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const content = await (await doc.getPage(n)).getTextContent();
      pages.push(content.items.map((it) => ("str" in it ? it.str : "")).join(" ").replace(/\s+/g, " "));
    }
    return pages;
  } finally {
    await task.destroy();
  }
}
/** PDF text runs may split anywhere, so text is compared with all white space removed. */
const squash = (t) => String(t ?? "").replace(/\s+/g, "");
const savePdf = (name, pdf) => {
  mkdirSync(join(OUT, "pdfs"), { recursive: true });
  writeFileSync(join(OUT, "pdfs", name), pdf);
};

function versionsMatch(actual) {
  check("both approved versions kept, same ids and fingerprints", sameTree(actual.map((s) => [s.id, s.version, s.fingerprint]), fixtureVersions.map((s) => [s.id, s.version, s.fingerprint])), actual.map((s) => `${s.version}:${s.fingerprint}`).join(", "));
  check("approved versions unchanged, every field", canonical(actual) === canonical(fixtureVersions));
}

// --- Network sampler -------------------------------------------------------------------------------------------------

const samplerCsv = join(OUT, "network-samples.csv");
const samplerStop = join(WORK, "stop-sampler");
let sampler = null;
function startSampler() {
  rmSync(samplerStop, { force: true });
  const script = resolve(import.meta.dirname, "net-sampler.ps1");
  sampler = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", script, "-Out", samplerCsv, "-StopFile", samplerStop], { stdio: "ignore", windowsHide: true });
}
async function stopSampler() {
  writeFileSync(samplerStop, "stop");
  if (sampler) await Promise.race([new Promise((r) => sampler.once("exit", r)), sleep(15_000)]);
  const rows = existsSync(samplerCsv) ? readFileSync(samplerCsv, "utf8").trim().split(/\r?\n/).slice(1).map((l) => l.split(",")) : [];
  const local = new Set(["127.0.0.1", "::1", "0.0.0.0", "::", ""]);
  const outside = rows.filter((r) => !local.has(r[4]) && r[6] !== "Listen");
  check("connections sampled", rows.length > 0, `${rows.length} samples`);
  check("no connection to a non-loopback address", outside.length === 0, outside.slice(0, 5).map((r) => `${r[4]}:${r[5]} (${r[6]})`).join("; "));
}

// --- The run ---------------------------------------------------------------------------------------------------------

const facts = { startedAt: new Date().toISOString(), runner: { os: process.env.ImageOS ?? null, version: process.env.ImageVersion ?? null, name: process.env.RUNNER_NAME ?? null }, old: OLD, new: NEW, fixtureSha256: createHash("sha256").update(fixtureText, "utf8").digest("hex") };
let upgradedData = null;

phase = "setup";
check("no Stratovell installed or running beforehand", !existsSync(INSTALL_DIR) && stratovellPids().length === 0, INSTALL_DIR);
check("no default profile beforehand", !existsSync(DEFAULT_PROFILE), DEFAULT_PROFILE);
startSampler();

await runPhase("install-0.1.3", async () => {
  const r = install(OLD.installer);
  check("silent per-user install finished", r.status === 0, r);
  const exe = installedExe();
  check("installed where expected", !!exe, INSTALL_DIR);
  const cmp = compareTrees(OLD.unpacked, INSTALL_DIR, [/^Uninstall Stratovell\.exe$/]);
  check("installed files match the 0.1.3 build", cmp.ok, { files: cmp.files, missing: cmp.missing.slice(0, 5), different: cmp.different.slice(0, 5), extra: cmp.extra.slice(0, 5) });
  check("not launched by the installer", (await waitFor(() => stratovellPids().length > 0, 10_000)) === null);
});

const data = newDataDir("data");

await runPhase("prepare-0.1.3", async () => {
  const app = launch(installedExe(), data, "prepare-0.1.3");
  const s = await connect(app, FIRST_LAUNCH_MS);
  const info = await appInfo(s.page);
  check("version 0.1.3", info.version === OLD.version, info.version);
  check("built from the 0.1.3 source", info.build.includes(OLD.commit.slice(0, 12)), info.build);
  check("test provider on", info.testProvider === true);
  check("the given data folder in use", resolve(info.dataFolder) === resolve(data), info.dataFolder);
  check("the saved workspace opened, with no load problem or recovery", !info.firstRun && info.loadProblem === null && info.recovery === null, { firstRun: info.firstRun, loadProblem: info.loadProblem, recovery: info.recovery });
  versionsMatch(await savedVersions(s.page));
  const review = await reviewText(s);
  check("Review & present lists both fingerprints", review.includes(v1.fingerprint) && review.includes(v2.fingerprint));
  for (const v of [v1, v2]) {
    const t = await meetingText(s, v.id);
    check(`meeting view of version ${v.version} opens`, t.includes(`Approved version ${v.version}`) && t.includes(v.fingerprint));
    const final = await requestPdf(s, v, "final");
    check(`0.1.3 issues version ${v.version}'s final PDF`, final.status === 200 && final.isPdf, final.status === 200 ? `${final.pdf.length} bytes` : final);
    if (final.pdf) savePdf(`0.1.3-v${v.version}-final.pdf`, final.pdf);
  }
  await closeApp(app, s);
  check("default profile still unused", !existsSync(DEFAULT_PROFILE));
});

await runPhase("upgrade-to-0.1.4", async () => {
  const before = tree(data);
  const r = install(NEW.installer);
  check("silent per-user upgrade finished", r.status === 0, r);
  const cmp = compareTrees(NEW.unpacked, INSTALL_DIR, [/^Uninstall Stratovell\.exe$/]);
  check("installed files match the 0.1.4 build byte for byte", cmp.ok, { files: cmp.files, missing: cmp.missing.slice(0, 5), different: cmp.different.slice(0, 5), extra: cmp.extra.slice(0, 5) });
  check("not launched by the installer", (await waitFor(() => stratovellPids().length > 0, 10_000)) === null);
  check("the data folder wasn't touched by the upgrade", sameTree(before, tree(data)));
  upgradedData = copyDataDir(data, "data-after-upgrade");
});

await runPhase("first-launch-0.1.4", async () => {
  const app = launch(installedExe(), data, "first-launch-0.1.4");
  const s = await connect(app, FIRST_LAUNCH_MS);
  const info = await appInfo(s.page);
  check("version 0.1.4", info.version === NEW.version, info.version);
  check("built from the reviewed source", info.build.includes(NEW.commit.slice(0, 12)), info.build);
  check("test provider on", info.testProvider === true);
  check("the upgraded workspace opened, with no load problem or recovery", !info.firstRun && info.loadProblem === null && info.recovery === null, { firstRun: info.firstRun, loadProblem: info.loadProblem, recovery: info.recovery });
  versionsMatch(await savedVersions(s.page));
  const review = await reviewText(s);
  check("Review & present lists both fingerprints", review.includes(v1.fingerprint) && review.includes(v2.fingerprint));

  const m1 = await meetingText(s, v1.id);
  check("version 1's meeting view shows no blocked status", m1.includes("Approved version 1") && m1.includes(v1.fingerprint) && !m1.includes(STATUS));
  const m2 = await meetingText(s, v2.id);
  check("version 2's meeting view says it can't be issued, and why", m2.includes(STATUS) && m2.includes(BELOW_ZERO) && m2.includes(v2.fingerprint));
  check("version 2's status is above the proposal title", m2.indexOf(STATUS) > -1 && m2.indexOf(STATUS) < m2.indexOf("Confidential Wealth Proposal"));
  saveText("0.1.4-v2-meeting-view.txt", m2);

  const f1 = await requestPdf(s, v1, "final");
  check("version 1's final PDF still issues", f1.status === 200 && f1.isPdf, f1.status === 200 ? `${f1.pdf.length} bytes` : f1);
  if (f1.pdf) {
    savePdf("0.1.4-v1-final.pdf", f1.pdf);
    const pages = await pdfPages(f1.pdf);
    const all = squash(pages.join(" "));
    check("version 1's final PDF carries its fingerprint and no blocked status", all.includes(v1.fingerprint) && !all.includes(squash(STATUS)), `${pages.length} pages`);
  }
  const f2 = await requestPdf(s, v2, "final");
  check("version 2's final PDF is refused", f2.status === 422, f2.status === 200 ? "issued" : { status: f2.status, failing: f2.failing });
  check("the refusal names the readiness check", (f2.failing ?? []).includes(EXECUTABLE), f2.failing);
  const d2 = await requestPdf(s, v2, "draft");
  check("version 2's draft copy is still produced", d2.status === 200 && d2.isPdf, d2.status === 200 ? `${d2.pdf.length} bytes` : d2);
  if (d2.pdf) {
    savePdf("0.1.4-v2-draft-copy.pdf", d2.pdf);
    const pages = await pdfPages(d2.pdf);
    check("its first page says it can't be issued, and why", squash(pages[0]).includes(squash(STATUS)) && squash(pages[0]).includes(squash(BELOW_ZERO)), pages[0]?.slice(0, 300));
  }

  // A second launch on the same data folder hands over to the open window and ends.
  const second = launch(installedExe(), data, "second-instance-0.1.4");
  const code = await Promise.race([second.exited, sleep(60_000).then(() => "timeout")]);
  check("a second launch ends at once", code === 0, `exit ${code}`);
  check("the first window still answers", (await s.page.evaluate(() => 1)) === 1);
  await closeApp(app, s);
  check("default profile still unused", !existsSync(DEFAULT_PROFILE));
});

await runPhase("relaunch-0.1.4", async () => {
  const app = launch(installedExe(), data, "relaunch-0.1.4");
  const s = await connect(app, LAUNCH_MS);
  const info = await appInfo(s.page);
  check("opens again without a problem", info.version === NEW.version && info.loadProblem === null && info.recovery === null);
  versionsMatch(await savedVersions(s.page));
  await closeApp(app, s);
});

await runPhase("recovery-from-previous-copy", async () => {
  // The current file is unreadable and the previous copy is readable: the app recovers from it and keeps the bad file.
  const dir = copyDataDir(upgradedData, "data-recovery-previous");
  writeFileSync(join(dir, "workspace", "workspace.json"), "{ not a workspace", "utf8");
  writeFileSync(join(dir, "workspace", "workspace.previous.json"), fixtureText, "utf8");
  const app = launch(installedExe(), dir, "recovery-previous-0.1.4");
  const s = await connect(app, LAUNCH_MS);
  const info = await appInfo(s.page);
  check("recovered from the previous copy", info.recovery?.from === "previous" && info.loadProblem === null, info.recovery);
  check("the unreadable file was kept aside", !!info.recovery?.movedAside && existsSync(join(info.recovery.movedAside, "workspace.json")), info.recovery?.movedAside);
  versionsMatch(await savedVersions(s.page));
  await closeApp(app, s);
});

await runPhase("unreadable-workspace", async () => {
  // Every saved copy is unreadable: the app says so, pauses saving and changes nothing on disk (Codex finding A, #118).
  const dir = join(WORK, "data-unreadable");
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(join(dir, "workspace"), { recursive: true });
  writeFileSync(join(dir, "workspace", "workspace.json"), "{ not a workspace", "utf8");
  const before = tree(join(dir, "workspace"));
  const app = launch(installedExe(), dir, "unreadable-0.1.4");
  const s = await connect(app, LAUNCH_MS);
  const info = await appInfo(s.page);
  check("reports the load problem, not a new workspace", info.loadProblem !== null && !info.firstRun, info.loadProblem);
  check("saving is paused", await s.page.evaluate(() => window.stratovellDesktop.workspace.loadProblem()));
  await closeApp(app, s);
  check("nothing in the workspace folder changed", sameTree(before, tree(join(dir, "workspace"))));
});

phase = "after";
await stopSampler();

// --- Report ----------------------------------------------------------------------------------------------------------

const checks = results.filter((r) => r.pass !== null);
const failed = checks.filter((r) => !r.pass);
facts.finishedAt = new Date().toISOString();
writeFileSync(join(OUT, "results.json"), JSON.stringify({ ...facts, passed: checks.length - failed.length, failed: failed.length, results }, null, 2) + "\n");
const phases = [...new Set(results.map((r) => r.phase))];
const md = [
  `# Private UAT ${OLD.version} -> ${NEW.version}: installed upgrade on a GitHub-hosted Windows runner`,
  "",
  `- 0.1.3 source \`${OLD.commit}\`; 0.1.4 source \`${NEW.commit}\`; runner image ${facts.runner.os ?? "?"} ${facts.runner.version ?? ""}`,
  `- Fictional workspace SHA-256 \`${facts.fixtureSha256}\`; hidden windows, --disable-gpu, the test provider, isolated data folders, watchdog`,
  `- **${checks.length - failed.length} of ${checks.length} checks passed.**`,
  "",
  "| Phase | Passed | Failed |",
  "|---|---|---|",
  ...phases.map((p) => `| ${p} | ${checks.filter((r) => r.phase === p && r.pass).length} | ${checks.filter((r) => r.phase === p && !r.pass).length} |`),
  "",
  ...(failed.length ? ["## Failed", "", ...failed.map((r) => `- [${r.phase}] ${r.name}${r.detail ? `: ${r.detail}` : ""}`), ""] : []),
  "Not covered: the owner's hands-on UAT, a visible window, Settings restore flows (headless tests only), signing and SmartScreen, uninstall, a real Claude request, and the Gateway's own hardware.",
  "",
].join("\n");
saveText("SUMMARY.md", md);
console.log(`\n${md}`);
if (failed.length) process.exitCode = 1;
