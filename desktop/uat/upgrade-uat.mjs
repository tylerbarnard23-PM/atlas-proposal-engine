// Private UAT 0.1.3 -> 0.1.4 (#119, PR #120): installs 0.1.3, opens the fictional workspace it saved, upgrades to
// 0.1.4 and checks the installed application. Run only by .github/workflows/desktop-upgrade-uat.yml.
//
// WHERE IT MAY RUN: a GitHub-hosted Windows runner, nothing else. It refuses to start anywhere else, so it can never
// install or launch Stratovell on the owner's computer (the Gateway: two incidents during Electron launches, on
// 24 and 29 November 2026).
//
// HOW IT RUNS STRATOVELL: every launch is hidden (off screen, never focused), with --disable-gpu, the labelled test
// provider (no model, no API key, no Anthropic request), an explicit isolated data folder (never the default
// profile), remote debugging allowed only through STRATOVELL_E2E=1. Installs are silent and per-user. Phases run one
// at a time under a watchdog (desktop/uat/phaseRunner.mjs): an overrun or a failed installation stops the phase's
// work, keeps its evidence in <out>/failures/<phase>/ and halts the run. A user-mode sampler lists Stratovell's TCP
// connections; its coverage of every tested phase is checked (desktop/uat/networkCoverage.mjs).
//
// WHAT IS COMPARED: the saved working workspace (accounts, holdings, recommendations, approved versions) as 0.1.3
// left it, against the same file after 0.1.4's first launch and after its relaunch (desktop/uat/workspaceCompare.mjs).
// PDFs are requested with the approved versions read back from the running app, not with the fixture's copies.
//
//   node desktop/uat/upgrade-uat.mjs --old-installer <exe> --old-unpacked <dir> --old-commit <sha>
//     --new-installer <exe> --new-unpacked <dir> --new-commit <sha> --harness-commit <sha>
//     --fixture <workspace.json> --out <dir>
//
// Results: <out>/results.json and <out>/SUMMARY.md, plus logs, saved workspaces, PDFs (fictional data), the
// sampler's CSV and any failure evidence. The exit code is 1 when any check failed. Failures are not fixed here.

import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, join, relative, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

// --- Where this may run (checked before anything else is loaded) ------------------------------------------------

if (process.platform !== "win32" || process.env.GITHUB_ACTIONS !== "true" || process.env.RUNNER_ENVIRONMENT !== "github-hosted") {
  console.error("Refusing to run: this harness installs and launches Stratovell, so it runs only on a GitHub-hosted Windows runner.");
  process.exit(2);
}

const { default: puppeteer } = await import("puppeteer-core");
const { createRunner, FatalPhaseError, throwIfStopped } = await import("./phaseRunner.mjs");
const { analyzeSamples } = await import("./networkCoverage.mjs");
const { canonical, stageChecks } = await import("./workspaceCompare.mjs");

// --- Arguments and constants ----------------------------------------------------------------------------------

const argv = process.argv.slice(2);
const arg = (name) => {
  const i = argv.indexOf(`--${name}`);
  if (i < 0 || !argv[i + 1]) throw new Error(`Missing --${name}`);
  return argv[i + 1];
};
const OLD = { version: "0.1.3", installer: resolve(arg("old-installer")), unpacked: resolve(arg("old-unpacked")), commit: arg("old-commit") };
const NEW = { version: "0.1.4", installer: resolve(arg("new-installer")), unpacked: resolve(arg("new-unpacked")), commit: arg("new-commit") };
const HARNESS_COMMIT = arg("harness-commit");
const FIXTURE = resolve(arg("fixture"));
const OUT = resolve(arg("out"));
const WORK = join(OUT, "work");
mkdirSync(WORK, { recursive: true });

const DEBUG_PORT = 9333;
const FIRST_LAUNCH_MS = 300_000; // the 0.1.3 run once saw a first launch take over 180 s to answer (first-run scanning)
const LAUNCH_MS = 180_000;
const PHASE_MS = 600_000;
const INSTALL_MS = 600_000;
const EXIT_MS = 60_000;
const DRAIN_MS = 60_000;
const SAMPLER_GAP_MS = 5_000;
const STATUS = "Final PDF can't be issued from this version";
const BELOW_ZERO = "An investment can't go below zero";
const EXECUTABLE = "Approved actions can be carried out as entered";
const INSTALL_DIR = join(process.env.LOCALAPPDATA ?? "", "Programs", "Stratovell");
const DEFAULT_PROFILE = join(process.env.APPDATA ?? "", "Stratovell");
/** Processes this run may own: the app, its installers and the NSIS uninstaller copies an upgrade runs. */
const OWNED = /^(Stratovell\.exe|Stratovell-Setup-.*\.exe|Uninstall Stratovell\.exe|Un_[A-Z]\.exe|Au_\.exe)$/i;

const fixtureText = readFileSync(FIXTURE, "utf8");
const fixtureVersions = JSON.parse(fixtureText).state.snapshots;
const fixtureV1 = fixtureVersions.find((s) => s.version === 1);
const fixtureV2 = fixtureVersions.find((s) => s.version === 2);
if (!fixtureV1 || !fixtureV2) throw new Error("The fixture must hold approved versions 1 and 2.");

// --- Recording ----------------------------------------------------------------------------------------------

const results = [];
let phase = "setup";
const fmt = (d) => (typeof d === "string" ? d : JSON.stringify(d));
function record(ph, name, pass, detail = "") {
  results.push({ phase: ph, name, pass: pass === null ? null : !!pass, detail: fmt(detail) });
  console.log(`${pass === null ? "INFO" : pass ? "PASS" : "FAIL"}  [${ph}] ${name}${detail ? `: ${fmt(detail)}` : ""}`);
  return !!pass;
}
const check = (name, pass, detail = "") => record(phase, name, pass, detail);
const note = (text) => record(phase, text, null);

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
const savedFile = (dataDir) => join(dataDir, "workspace", "workspace.json");
const readSaved = (dataDir) => readFileSync(savedFile(dataDir), "utf8");

function newDataDir(name) {
  const dir = join(WORK, name);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(join(dir, "workspace"), { recursive: true });
  writeFileSync(savedFile(dir), fixtureText, "utf8");
  return dir;
}
const copyDataDir = (from, name) => {
  const dir = join(WORK, name);
  rmSync(dir, { recursive: true, force: true });
  cpSync(from, dir, { recursive: true });
  return dir;
};
const saveText = (name, text) => {
  mkdirSync(join(OUT, ...name.split("/").slice(0, -1)), { recursive: true });
  writeFileSync(join(OUT, name), text, "utf8");
};
/** Keeps the saved workspace of a stage, so the comparison can be repeated from the artifact. */
const keepStage = (stage, text) => saveText(`workspaces/${stage}.workspace.json`, text);

// --- Processes ------------------------------------------------------------------------------------------------

function ownedProcesses() {
  const r = spawnSync("tasklist", ["/FO", "CSV", "/NH"], { encoding: "utf8" });
  return (r.stdout ?? "")
    .split(/\r?\n/)
    .map((l) => l.match(/^"([^"]+)","(\d+)"/))
    .filter((m) => m && OWNED.test(m[1]))
    .map((m) => `${m[1]} (${m[2]})`);
}
const stratovellRunning = () => ownedProcesses().some((p) => p.startsWith("Stratovell.exe"));
function killAll(reason) {
  const names = [...new Set(ownedProcesses().map((p) => p.replace(/ \(\d+\)$/, "")))];
  if (!names.length) return;
  record(phase, `watchdog ended ${names.join(", ")}`, null, reason);
  for (const n of names) spawnSync("taskkill", ["/IM", n, "/T", "/F"], { encoding: "utf8" });
}
async function waitFor(fn, ms, { every = 500, signal } = {}) {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    throwIfStopped(signal);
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

/** Data folders and process logs the current phase used, so a failure's evidence can be kept. */
let phaseDataDirs = new Set();
let phaseLabels = new Set();
function preserveEvidence(ph, info) {
  const dir = join(OUT, "failures", ph);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "failure.json"), JSON.stringify(info, null, 2) + "\n");
  writeFileSync(join(dir, "tasklist.txt"), spawnSync("tasklist", ["/V"], { encoding: "utf8" }).stdout ?? "");
  for (const label of phaseLabels) for (const f of readdirSync(OUT).filter((n) => n.startsWith(label))) cpSync(join(OUT, f), join(dir, f));
  for (const data of phaseDataDirs) {
    for (const sub of ["logs", "workspace"]) if (existsSync(join(data, sub))) cpSync(join(data, sub), join(dir, basename(data), sub), { recursive: true });
  }
  if (existsSync(samplerCsv)) cpSync(samplerCsv, join(dir, "network-samples-so-far.csv"));
}

const runner = createRunner({
  record,
  onPhase: (name) => {
    phase = name;
    phaseDataDirs = new Set();
    phaseLabels = new Set();
  },
  listProcesses: ownedProcesses,
  killAll,
  preserveEvidence,
  sleep: (ms) => sleep(ms),
  drainMs: DRAIN_MS,
  log: (s) => console.log(s),
});

/** Runs an installer silently, per-user. Fatal (halts the run) on a non-zero exit, an error or an overrun. */
async function install(installer, signal) {
  const started = Date.now();
  const child = spawn(installer, ["/S", "/currentuser"], { windowsHide: true, stdio: "ignore" });
  const stop = () => spawnSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], { encoding: "utf8" });
  signal.addEventListener("abort", stop, { once: true });
  const result = await Promise.race([
    new Promise((done) => {
      child.once("exit", (code) => done({ code }));
      child.once("error", (error) => done({ error: error.message }));
    }),
    sleep(INSTALL_MS).then(() => ({ timeout: true })),
  ]);
  signal.removeEventListener("abort", stop);
  const seconds = Math.round((Date.now() - started) / 1000);
  if (result.timeout) {
    stop();
    throw new FatalPhaseError(`${basename(installer)} didn't finish within ${INSTALL_MS / 1000} s`);
  }
  if (result.error || result.code !== 0) throw new FatalPhaseError(`${basename(installer)} failed (${result.error ?? `exit ${result.code}`}) after ${seconds} s`);
  check("silent per-user install finished", true, `${seconds} s`);
}
function installedExe() {
  const exe = join(INSTALL_DIR, "Stratovell.exe");
  if (!existsSync(exe)) throw new FatalPhaseError(`Stratovell.exe isn't installed in ${INSTALL_DIR}`);
  return exe;
}

/** Starts Stratovell hidden, without GPU, with the test provider and the given data folder. */
function launch(dataDir, label) {
  const exe = installedExe();
  phaseDataDirs.add(dataDir);
  phaseLabels.add(label);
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

async function connect(app, ms, signal) {
  const answered = await waitFor(async () => (await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/version`, { signal: AbortSignal.timeout(2_000) })).ok, ms, { every: 1_000, signal });
  check("debugging endpoint answered", answered, `${Math.round((Date.now() - app.started) / 1000)} s after launch`);
  if (!answered) throw new Error("the debugging endpoint never answered");
  const browser = await puppeteer.connect({ browserURL: `http://127.0.0.1:${DEBUG_PORT}`, defaultViewport: null, protocolTimeout: 120_000 });
  signal.addEventListener("abort", () => void browser.disconnect().catch(() => {}), { once: true });
  const page = await waitFor(
    async () => {
      for (const p of await browser.pages()) {
        const url = p.url();
        if (/^http:\/\/127\.0\.0\.1:\d+\//.test(url) && !url.includes("/api/copilot/local/pair") && (await p.evaluate(() => typeof window.stratovellDesktop?.info === "function" && document.readyState === "complete"))) return p;
      }
      return null;
    },
    ms,
    { signal }
  );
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
  const left = await waitFor(() => !stratovellRunning(), 30_000);
  check("no Stratovell process left", left, ownedProcesses().join(", "));
  if (existsSync(log)) cpSync(log, join(OUT, `${app.label}.stratovell.log`));
}

// --- What the app shows -------------------------------------------------------------------------------------------

const appInfo = (page) => page.evaluate(() => window.stratovellDesktop.info());
/** The approved versions as the running app holds them (the saved workspace, read without adopting its revision). */
const readBackVersions = async (page) => JSON.parse(await page.evaluate(() => window.stratovellDesktop.workspace.peek())).state.snapshots;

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

/** The app's own copy of each approved version, checked against the fixture's ids and fingerprints. */
async function versionsFromApp(page) {
  const versions = await readBackVersions(page);
  const v1 = versions.find((s) => s.version === 1);
  const v2 = versions.find((s) => s.version === 2);
  check("the app holds approved versions 1 and 2, with the fixture's ids and fingerprints", v1?.id === fixtureV1.id && v1?.fingerprint === fixtureV1.fingerprint && v2?.id === fixtureV2.id && v2?.fingerprint === fixtureV2.fingerprint, versions.map((s) => `${s.version}:${s.id}:${s.fingerprint}`).join(", "));
  if (!v1 || !v2) throw new Error("the app doesn't hold both approved versions");
  return { v1, v2 };
}
const recordStage = (stage, beforeText, afterText) => {
  for (const c of stageChecks(stage, beforeText, afterText)) check(c.name, c.pass, c.detail);
};

// --- Network sampler -------------------------------------------------------------------------------------------------

const samplerCsv = join(OUT, "network-samples.csv");
const samplerStop = join(WORK, "stop-sampler");
const samplerState = { exitedAt: null, exitCode: null, stopRequestedAt: null };
let sampler = null;
async function startSampler() {
  rmSync(samplerStop, { force: true });
  const script = resolve(import.meta.dirname, "net-sampler.ps1");
  sampler = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", script, "-Out", samplerCsv, "-StopFile", samplerStop], { stdio: "ignore", windowsHide: true });
  sampler.once("exit", (code) => {
    samplerState.exitedAt = Date.now();
    samplerState.exitCode = code;
    if (samplerState.stopRequestedAt === null) record(phase, "network sampler exited early", false, `exit ${code}`);
  });
  // The first heartbeat proves it is looking before any tested phase starts.
  const looking = await waitFor(() => existsSync(samplerCsv) && /,heartbeat,/.test(readFileSync(samplerCsv, "utf8")), 60_000);
  check("network sampler running before the first tested phase", looking && samplerState.exitedAt === null);
}
async function stopSampler(testedPhases) {
  samplerState.stopRequestedAt = Date.now();
  writeFileSync(samplerStop, "stop");
  if (sampler && samplerState.exitedAt === null) await Promise.race([new Promise((r) => sampler.once("exit", r)), sleep(15_000)]);
  if (samplerState.exitedAt === null) {
    spawnSync("taskkill", ["/PID", String(sampler.pid), "/T", "/F"], { encoding: "utf8" });
    note("network sampler had to be ended after the stop request");
  }
  const a = analyzeSamples({ csv: existsSync(samplerCsv) ? readFileSync(samplerCsv, "utf8") : "", phases: testedPhases, sampler: samplerState, maxGapMs: SAMPLER_GAP_MS });
  check("network sampler ran until asked to stop", !a.earlyExit, a.earlyExit ?? "");
  check("network sampling covered every tested phase", a.gaps.length === 0, a.gaps.slice(0, 5).map((g) => `${g.phase}: ${g.ms} ms from ${g.from}`).join("; "));
  check("no external TCP connection observed while sampling", a.readable && !a.externalObserved, a.statement);
  if (a.samplerErrors.length) note(`network sampler recorded ${a.samplerErrors.length} failed pass(es)`);
  writeFileSync(join(OUT, "network-coverage.json"), JSON.stringify(a, null, 2) + "\n");
  return a;
}

// --- The run ---------------------------------------------------------------------------------------------------------

const facts = {
  startedAt: new Date().toISOString(),
  commits: { app013: OLD.commit, app014: NEW.commit, testScripts: HARNESS_COMMIT },
  runner: { os: process.env.ImageOS ?? null, version: process.env.ImageVersion ?? null, name: process.env.RUNNER_NAME ?? null },
  installers: { old: { file: basename(OLD.installer), sha256: sha256(OLD.installer) }, new: { file: basename(NEW.installer), sha256: sha256(NEW.installer) } },
  fixtureSha256: createHash("sha256").update(fixtureText, "utf8").digest("hex"),
};
const data = newDataDir("data");
let savedBy013 = null;
let upgradedCopy = null;

check("no Stratovell installed or running beforehand", !existsSync(INSTALL_DIR) && ownedProcesses().length === 0, INSTALL_DIR);
check("no default profile beforehand", !existsSync(DEFAULT_PROFILE), DEFAULT_PROFILE);
await startSampler();

await runner.run(
  "install-0.1.3",
  async (signal) => {
    await install(OLD.installer, signal);
    const cmp = compareTrees(OLD.unpacked, INSTALL_DIR, [/^Uninstall Stratovell\.exe$/]);
    if (!check("installed files match the 0.1.3 build", cmp.ok, { files: cmp.files, missing: cmp.missing.slice(0, 5), different: cmp.different.slice(0, 5), extra: cmp.extra.slice(0, 5) })) throw new FatalPhaseError("the installed 0.1.3 doesn't match its build");
    check("not launched by the installer", (await waitFor(() => stratovellRunning(), 10_000, { signal })) === null);
  },
  { ms: INSTALL_MS + 120_000 }
);

await runner.run(
  "prepare-0.1.3",
  async (signal) => {
    const app = launch(data, "prepare-0.1.3");
    const s = await connect(app, FIRST_LAUNCH_MS, signal);
    const info = await appInfo(s.page);
    check("version 0.1.3", info.version === OLD.version, info.version);
    check("built from the 0.1.3 source", info.build.includes(OLD.commit.slice(0, 12)), info.build);
    check("test provider on", info.testProvider === true);
    check("the given data folder in use", resolve(info.dataFolder) === resolve(data), info.dataFolder);
    check("the saved workspace opened, with no load problem or recovery", !info.firstRun && info.loadProblem === null && info.recovery === null, { firstRun: info.firstRun, loadProblem: info.loadProblem, recovery: info.recovery });
    const { v1, v2 } = await versionsFromApp(s.page);
    throwIfStopped(signal);
    const review = await reviewText(s);
    check("Review & present lists both fingerprints", review.includes(v1.fingerprint) && review.includes(v2.fingerprint));
    for (const v of [v1, v2]) {
      throwIfStopped(signal);
      const t = await meetingText(s, v.id);
      check(`meeting view of version ${v.version} opens`, t.includes(`Approved version ${v.version}`) && t.includes(v.fingerprint));
      const final = await requestPdf(s, v, "final");
      check(`0.1.3 issues version ${v.version}'s final PDF (version read back from the app)`, final.status === 200 && final.isPdf, final.status === 200 ? `${final.pdf.length} bytes` : final);
      if (final.pdf) savePdf(`0.1.3-v${v.version}-final.pdf`, final.pdf);
    }
    await closeApp(app, s);
    savedBy013 = readSaved(data);
    keepStage("1-before-upgrade", savedBy013);
    recordStage("0.1.3 against the fixture", fixtureText, savedBy013);
    check("default profile still unused", !existsSync(DEFAULT_PROFILE));
  },
  { ms: PHASE_MS }
);

await runner.run(
  "upgrade-to-0.1.4",
  async (signal) => {
    const before = tree(data);
    await install(NEW.installer, signal);
    const cmp = compareTrees(NEW.unpacked, INSTALL_DIR, [/^Uninstall Stratovell\.exe$/]);
    if (!check("installed files match the 0.1.4 build byte for byte", cmp.ok, { files: cmp.files, missing: cmp.missing.slice(0, 5), different: cmp.different.slice(0, 5), extra: cmp.extra.slice(0, 5) })) throw new FatalPhaseError("the installed 0.1.4 doesn't match its build");
    check("not launched by the installer", (await waitFor(() => stratovellRunning(), 10_000, { signal })) === null);
    check("the data folder wasn't touched by the upgrade", sameTree(before, tree(data)));
    upgradedCopy = copyDataDir(data, "data-after-upgrade");
  },
  { ms: INSTALL_MS + 120_000 }
);

await runner.run(
  "first-launch-0.1.4",
  async (signal) => {
    if (!savedBy013) throw new Error("there is no workspace saved by 0.1.3 to compare with");
    const app = launch(data, "first-launch-0.1.4");
    const s = await connect(app, FIRST_LAUNCH_MS, signal);
    const info = await appInfo(s.page);
    check("version 0.1.4", info.version === NEW.version, info.version);
    check("built from the reviewed application source", info.build.includes(NEW.commit.slice(0, 12)), info.build);
    check("test provider on", info.testProvider === true);
    check("the upgraded workspace opened, with no load problem or recovery", !info.firstRun && info.loadProblem === null && info.recovery === null, { firstRun: info.firstRun, loadProblem: info.loadProblem, recovery: info.recovery });
    // Every request below uses the versions as the upgraded app read them back, never the fixture's copies.
    const { v1, v2 } = await versionsFromApp(s.page);
    check("the read-back versions equal what 0.1.3 saved, every field", canonical([v1, v2]) === canonical(JSON.parse(savedBy013).state.snapshots.filter((x) => x.version <= 2)));
    throwIfStopped(signal);
    const review = await reviewText(s);
    check("Review & present lists both fingerprints", review.includes(v1.fingerprint) && review.includes(v2.fingerprint));

    const m1 = await meetingText(s, v1.id);
    check("version 1's meeting view shows no blocked status", m1.includes("Approved version 1") && m1.includes(v1.fingerprint) && !m1.includes(STATUS));
    const m2 = await meetingText(s, v2.id);
    check("version 2's meeting view says it can't be issued, and why", m2.includes(STATUS) && m2.includes(BELOW_ZERO) && m2.includes(v2.fingerprint));
    check("version 2's status is above the proposal title", m2.indexOf(STATUS) > -1 && m2.indexOf(STATUS) < m2.indexOf("Confidential Wealth Proposal"));
    saveText("0.1.4-v2-meeting-view.txt", m2);
    throwIfStopped(signal);

    const f1 = await requestPdf(s, v1, "final");
    check("version 1's final PDF still issues", f1.status === 200 && f1.isPdf, f1.status === 200 ? `${f1.pdf.length} bytes` : f1);
    if (f1.pdf) {
      savePdf("0.1.4-v1-final.pdf", f1.pdf);
      const all = squash((await pdfPages(f1.pdf)).join(" "));
      check("version 1's final PDF carries its fingerprint and no blocked status", all.includes(v1.fingerprint) && !all.includes(squash(STATUS)));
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
    throwIfStopped(signal);

    // A second launch on the same data folder hands over to the open window and ends.
    const second = launch(data, "second-instance-0.1.4");
    const code = await Promise.race([second.exited, sleep(60_000).then(() => "timeout")]);
    check("a second launch ends at once", code === 0, `exit ${code}`);
    check("the first window still answers", (await s.page.evaluate(() => 1)) === 1);
    await closeApp(app, s);
    const afterFirst = readSaved(data);
    keepStage("2-after-first-launch", afterFirst);
    recordStage("after 0.1.4's first launch", savedBy013, afterFirst);
    check("default profile still unused", !existsSync(DEFAULT_PROFILE));
  },
  { ms: PHASE_MS }
);

await runner.run(
  "relaunch-0.1.4",
  async (signal) => {
    const app = launch(data, "relaunch-0.1.4");
    const s = await connect(app, LAUNCH_MS, signal);
    const info = await appInfo(s.page);
    check("opens again without a problem", info.version === NEW.version && info.loadProblem === null && info.recovery === null);
    await versionsFromApp(s.page);
    await closeApp(app, s);
    const afterRelaunch = readSaved(data);
    keepStage("3-after-relaunch", afterRelaunch);
    recordStage("after 0.1.4's relaunch", savedBy013, afterRelaunch);
  },
  { ms: PHASE_MS }
);

await runner.run(
  "recovery-from-previous-copy",
  async (signal) => {
    // The current file is unreadable and the previous copy is readable: the app recovers from it and keeps the bad file.
    if (!upgradedCopy || !savedBy013) throw new Error("no upgraded data folder to start from");
    const dir = copyDataDir(upgradedCopy, "data-recovery-previous");
    writeFileSync(savedFile(dir), "{ not a workspace", "utf8");
    writeFileSync(join(dir, "workspace", "workspace.previous.json"), savedBy013, "utf8");
    const app = launch(dir, "recovery-previous-0.1.4");
    const s = await connect(app, LAUNCH_MS, signal);
    const info = await appInfo(s.page);
    check("recovered from the previous copy", info.recovery?.from === "previous" && info.loadProblem === null, info.recovery);
    check("the unreadable file was kept aside", !!info.recovery?.movedAside && existsSync(join(info.recovery.movedAside, "workspace.json")), info.recovery?.movedAside);
    await versionsFromApp(s.page);
    await closeApp(app, s);
    recordStage("after recovery from the previous copy", savedBy013, readSaved(dir));
  },
  { ms: PHASE_MS }
);

await runner.run(
  "unreadable-workspace",
  async (signal) => {
    // Every saved copy is unreadable: the app says so, pauses saving and changes nothing on disk (Codex finding A, #118).
    const dir = join(WORK, "data-unreadable");
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(join(dir, "workspace"), { recursive: true });
    writeFileSync(savedFile(dir), "{ not a workspace", "utf8");
    const before = tree(join(dir, "workspace"));
    const app = launch(dir, "unreadable-0.1.4");
    const s = await connect(app, LAUNCH_MS, signal);
    const info = await appInfo(s.page);
    check("reports the load problem, not a new workspace", info.loadProblem !== null && !info.firstRun, info.loadProblem);
    check("saving is paused", await s.page.evaluate(() => window.stratovellDesktop.workspace.loadProblem()));
    await closeApp(app, s);
    check("nothing in the workspace folder changed", sameTree(before, tree(join(dir, "workspace"))));
  },
  { ms: PHASE_MS }
);

phase = "after";
const network = await stopSampler(runner.phases.filter((p) => p.start !== null));

// --- Report ----------------------------------------------------------------------------------------------------------

const checks = results.filter((r) => r.pass !== null);
const failed = checks.filter((r) => !r.pass);
facts.finishedAt = new Date().toISOString();
facts.halted = runner.halted;
facts.phases = runner.phases.map((p) => ({ ...p, start: p.start && new Date(p.start).toISOString(), end: p.end && new Date(p.end).toISOString() }));
facts.network = { statement: network.statement, externalObserved: network.externalObserved, coverageComplete: network.coverageComplete };
writeFileSync(join(OUT, "results.json"), JSON.stringify({ ...facts, passed: checks.length - failed.length, failed: failed.length, results }, null, 2) + "\n");
const phases = [...new Set(results.map((r) => r.phase))];
const md = [
  `# Private UAT ${OLD.version} -> ${NEW.version}: installed upgrade on a GitHub-hosted Windows runner`,
  "",
  `- **Application sources:** 0.1.3 \`${OLD.commit}\`; 0.1.4 \`${NEW.commit}\`. **Test scripts:** \`${HARNESS_COMMIT}\`.`,
  `- **Installers (not uploaded):** ${facts.installers.old.file} \`${facts.installers.old.sha256}\`; ${facts.installers.new.file} \`${facts.installers.new.sha256}\``,
  `- Runner image ${facts.runner.os ?? "?"} ${facts.runner.version ?? ""}. Fictional workspace SHA-256 \`${facts.fixtureSha256}\`. Hidden windows, --disable-gpu, the test provider, isolated data folders, a watchdog per phase.`,
  `- **Network:** ${network.statement}`,
  runner.halted ? `- **HALTED after ${runner.halted.phase}:** ${runner.halted.reason}. Later phases were not run; evidence is in failures/.` : "- Every phase ran.",
  `- **${checks.length - failed.length} of ${checks.length} checks passed.**`,
  "",
  "| Phase | Status | Passed | Failed |",
  "|---|---|---|---|",
  ...phases.map((p) => `| ${p} | ${runner.phases.find((x) => x.name === p)?.status ?? ""} | ${checks.filter((r) => r.phase === p && r.pass).length} | ${checks.filter((r) => r.phase === p && !r.pass).length} |`),
  "",
  ...(failed.length ? ["## Failed", "", ...failed.map((r) => `- [${r.phase}] ${r.name}${r.detail ? `: ${r.detail}` : ""}`), ""] : []),
  "Not covered: the owner's hands-on UAT, a visible window, Settings restore flows (headless tests only), signing and SmartScreen, uninstall, a real Claude request, and the Gateway's own hardware.",
  "",
].join("\n");
saveText("SUMMARY.md", md);
console.log(`\n${md}`);
if (failed.length) process.exitCode = 1;
