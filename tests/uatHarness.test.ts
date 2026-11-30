import { describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import * as path from "node:path";
import { compareWorkspaces, stageChecks } from "../desktop/uat/workspaceCompare.mjs";
import { createRunner, FatalPhaseError, throwIfStopped, type FailureEvidence } from "../desktop/uat/phaseRunner.mjs";
import { analyzeSamples, coverageChecks, CSV_HEADER, isLocalAddress } from "../desktop/uat/networkCoverage.mjs";
import { exitCodeFor, renderSummary, type Result } from "../desktop/uat/report.mjs";
import { PLAN, runUpgradePlan, type PlanContext } from "../desktop/uat/upgradePlan.mjs";

// #119, private UAT 0.1.3 -> 0.1.4: the failure handling of the hosted Windows run (desktop/uat/), checked here
// with fakes. Nothing is built, installed or launched. Fictional data only.

const ROOT = path.join(__dirname, "..");
const SAVED = readFileSync(path.join(__dirname, "fixtures", "uat-0.1.3", "workspace.json"), "utf8");
type Saved = { state: { holdings: { id: string; nativeMarketValue: number }[]; recommendations: { id: string; rationale: string }[]; snapshots: unknown[]; accounts: unknown[]; workingDraft: { scopeAccountIds: string[] | null }; client: { fullName: string }; advisor: { firmName: string } }; version: number };
const edit = (fn: (s: Saved) => void) => {
  const s = JSON.parse(SAVED) as Saved;
  fn(s);
  return JSON.stringify(s);
};
const failing = (checks: { name: string; pass: boolean }[]) => checks.filter((c) => !c.pass).map((c) => c.name);

describe("finding 2: the saved workspace is compared part by part", () => {
  it("an unchanged workspace passes every part, whatever order keys were written in", () => {
    const reKeyed = edit((s) => (s.state.holdings = s.state.holdings.map((h) => Object.fromEntries(Object.entries(h).reverse()) as never)));
    expect(compareWorkspaces(SAVED, reKeyed).same).toBe(true);
    expect(failing(stageChecks("after first launch", SAVED, reKeyed))).toEqual([]);
  });

  it("an approved version that survives does not hide a holding that disappeared", () => {
    const lost = edit((s) => (s.state.holdings = s.state.holdings.filter((h) => h.id !== "h_uat_bond_fund")));
    const c = compareWorkspaces(SAVED, lost);
    expect(c.parts.snapshots.same).toBe(true);
    expect(c.parts.holdings).toMatchObject({ same: false, missing: ["h_uat_bond_fund"], before: 3, after: 2 });
    expect(c.same).toBe(false);
    expect(failing(stageChecks("after relaunch", SAVED, lost))).toEqual(["after relaunch: holdings unchanged"]);
  });

  it("a changed holding value or recommendation fails its own part", () => {
    const moved = edit((s) => {
      s.state.holdings[0].nativeMarketValue += 1;
      s.state.recommendations[0].rationale = "Changed.";
    });
    expect(failing(stageChecks("after first launch", SAVED, moved))).toEqual(["after first launch: holdings unchanged", "after first launch: recommendations unchanged"]);
  });

  it("a lost approved version, a reordered list or an unreadable file each fail", () => {
    expect(failing(stageChecks("s", SAVED, edit((s) => s.state.snapshots.pop())))).toEqual(["s: snapshots unchanged"]);
    expect(failing(stageChecks("s", SAVED, edit((s) => s.state.holdings.reverse())))).toEqual(["s: holdings unchanged"]);
    expect(stageChecks("s", SAVED, "{ not a workspace")).toMatchObject([{ name: "s: saved workspace readable", pass: false }]);
  });
});

/** A fake world for the runner: processes that can be ended (or not), and a record of what happened. */
function world(opts: { survivesKill?: string[] } = {}) {
  const running = new Set<string>();
  const log: string[] = [];
  const evidence: { phase: string; info: FailureEvidence }[] = [];
  const records: { phase: string; name: string; pass: boolean | null; detail?: unknown }[] = [];
  const runner = createRunner({
    record: (phase, name, pass, detail) => void records.push({ phase, name, pass, detail }),
    listProcesses: () => [...running],
    killAll: (reason) => {
      log.push(`kill: ${reason}`);
      for (const p of [...running]) if (!opts.survivesKill?.includes(p)) running.delete(p);
    },
    preserveEvidence: (phase, info) => void evidence.push({ phase, info }),
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    drainMs: 100,
  });
  return { runner, running, log, evidence, records };
}
const neverUnlessStopped = (signal: AbortSignal) => new Promise((_, reject) => signal.addEventListener("abort", () => reject(new Error("stopped")), { once: true }));

describe("finding 3: an overrun or a failed installation stops the work, keeps the evidence and halts the run", () => {
  it("an overrun phase is told to stop, its processes are ended, its evidence kept, and the next phase never starts", async () => {
    const w = world();
    let secondStarted = false;
    const first = await w.runner.run(
      "first-launch-0.1.4",
      async (signal) => {
        w.running.add("Stratovell.exe (101)");
        await neverUnlessStopped(signal);
      },
      { ms: 30 }
    );
    await w.runner.run("relaunch-0.1.4", () => void (secondStarted = true), { ms: 1_000 });
    expect(first.status).toBe("timed out");
    expect(w.log).toEqual(["kill: first-launch-0.1.4: the phase overran 0 s"]);
    expect(w.evidence).toHaveLength(1);
    expect(w.evidence[0]).toMatchObject({ phase: "first-launch-0.1.4", info: { status: "timed out", runningAtFailure: ["Stratovell.exe (101)"], stillRunning: [], codeFinished: true } });
    expect(secondStarted).toBe(false);
    expect(w.runner.halted?.phase).toBe("first-launch-0.1.4");
    expect(w.runner.phases.map((p) => [p.name, p.status])).toEqual([
      ["first-launch-0.1.4", "timed out"],
      ["relaunch-0.1.4", "not run"],
    ]);
    expect(w.records).toContainEqual(expect.objectContaining({ phase: "relaunch-0.1.4", name: "phase not run", pass: false }));
  });

  it("a phase whose code is still running after the stop keeps every later phase from starting", async () => {
    const w = world();
    let release!: () => void;
    const stuck = new Promise<void>((r) => (release = r));
    const started: string[] = [];
    await w.runner.run("upgrade-to-0.1.4", () => stuck, { ms: 30 }); // ignores the stop request
    await w.runner.run("first-launch-0.1.4", () => void started.push("first-launch"), { ms: 1_000 });
    await w.runner.run("relaunch-0.1.4", () => void started.push("relaunch"), { ms: 1_000 });
    expect(started).toEqual([]);
    expect(w.evidence[0].info.codeFinished).toBe(false);
    expect(w.runner.halted?.reason).toMatch(/its code was still running/);
    release();
  });

  it("a failed installation is fatal: evidence kept, and nothing runs on the broken installation", async () => {
    const w = world();
    let launched = false;
    await w.runner.run(
      "upgrade-to-0.1.4",
      async () => {
        w.running.add("Stratovell-Setup-0.1.4-x64-unsigned-UAT.exe (202)");
        throw new FatalPhaseError("Stratovell-Setup-0.1.4-x64-unsigned-UAT.exe failed (exit 2) after 40 s");
      },
      { ms: 1_000 }
    );
    await w.runner.run("first-launch-0.1.4", () => void (launched = true), { ms: 1_000 });
    expect(launched).toBe(false);
    expect(w.evidence[0].info).toMatchObject({ status: "failed (fatal)", runningAtFailure: ["Stratovell-Setup-0.1.4-x64-unsigned-UAT.exe (202)"], stillRunning: [] });
    expect(w.runner.halted).toMatchObject({ phase: "upgrade-to-0.1.4", reason: expect.stringMatching(/exit 2/) });
  });

  it("a process that survives being ended halts the run", async () => {
    const w = world({ survivesKill: ["Stratovell.exe (303)"] });
    let next = false;
    await w.runner.run(
      "relaunch-0.1.4",
      async () => {
        w.running.add("Stratovell.exe (303)");
        throw new Error("the app window never opened");
      },
      { ms: 1_000 }
    );
    await w.runner.run("recovery-from-previous-copy", () => void (next = true), { ms: 1_000 });
    expect(next).toBe(false);
    expect(w.evidence[0].info.stillRunning).toEqual(["Stratovell.exe (303)"]);
    expect(w.runner.halted?.reason).toMatch(/still running: Stratovell\.exe \(303\)/);
  });

  it("an ordinary failure that leaves nothing running is recorded, and the run carries on", async () => {
    const w = world();
    let next = false;
    await w.runner.run(
      "recovery-from-previous-copy",
      async () => {
        throw new Error("the app window never opened");
      },
      { ms: 1_000 }
    );
    await w.runner.run("unreadable-workspace", () => void (next = true), { ms: 1_000 });
    expect(next).toBe(true);
    expect(w.runner.halted).toBeNull();
    expect(w.evidence).toHaveLength(1);
  });

  it("a phase that finishes but leaves the app running is recorded and cleaned up", async () => {
    const w = world();
    await w.runner.run("prepare-0.1.3", () => void w.running.add("Stratovell.exe (404)"), { ms: 1_000 });
    expect(w.records).toContainEqual(expect.objectContaining({ name: "nothing left running at the end of the phase", pass: false, detail: "Stratovell.exe (404)" }));
    expect(w.running.size).toBe(0);
    expect(w.runner.halted).toBeNull();
  });

  it("phase code checks its stop signal between steps", () => {
    const c = new AbortController();
    expect(() => throwIfStopped(c.signal)).not.toThrow();
    c.abort("the phase overran 600 s");
    expect(() => throwIfStopped(c.signal)).toThrow(/stopped: the phase overran 600 s/);
  });
});

const T0 = Date.parse("2026-12-01T10:00:00.000Z");
const at = (s: number) => new Date(T0 + s * 1000).toISOString();
const beat = (s: number, n = 1) => `${at(s)},heartbeat,${n},,,,,`;
const tcp = (s: number, remote: string, port: number, state: string) => `${at(s)},tcp,4242,127.0.0.1,51000,${remote},${port},${state}`;
const csv = (...rows: string[]) => ["﻿" + CSV_HEADER, ...rows].join("\r\n") + "\r\n";
const PHASES = [
  { name: "prepare-0.1.3", start: T0 + 1_000, end: T0 + 10_000 },
  { name: "first-launch-0.1.4", start: T0 + 12_000, end: T0 + 20_000 },
];
const everySecond = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => beat(from + i));

describe("finding 4: the network sampler's exit, its coverage, and what it saw", () => {
  it("full coverage with only loopback traffic reports no external connection", () => {
    const a = analyzeSamples({ csv: csv(...everySecond(0, 21), tcp(5, "127.0.0.1", 47613, "Established"), tcp(5, "0.0.0.0", 0, "Listen")), phases: PHASES, sampler: { exitedAt: T0 + 22_000, exitCode: 0, stopRequestedAt: T0 + 21_500 } });
    expect(a).toMatchObject({ readable: true, earlyExit: null, gaps: [], externalObserved: false, coverageComplete: true });
    expect(a.statement).toMatch(/^External TCP connections observed during sampling: none \(22 sampler passes, 2 connection rows\)\. Coverage was complete/);
  });

  it("an early exit is detected, and 'none' is qualified as covering only the sampled periods", () => {
    const a = analyzeSamples({ csv: csv(...everySecond(0, 14)), phases: PHASES, sampler: { exitedAt: T0 + 14_500, exitCode: 1, stopRequestedAt: T0 + 21_500 } });
    expect(a.earlyExit).toEqual({ at: at(14.5), code: 1 });
    expect(a.gaps).toEqual([expect.objectContaining({ phase: "first-launch-0.1.4", from: at(14), to: at(20) })]);
    expect(a.coverageComplete).toBe(false);
    expect(a.statement).toMatch(/none .* Coverage was INCOMPLETE: the sampler exited early .* "none" covers only the sampled periods/);
  });

  it("a gap inside a tested phase is missing coverage, even while the sampler kept running", () => {
    const a = analyzeSamples({ csv: csv(...everySecond(0, 4), ...everySecond(11, 21)), phases: PHASES, sampler: { exitedAt: T0 + 22_000, exitCode: 0, stopRequestedAt: T0 + 21_500 } });
    expect(a.earlyExit).toBeNull();
    expect(a.gaps).toEqual([{ phase: "prepare-0.1.3", from: at(4), to: at(10), ms: 6_000 }]);
    expect(a.coverageComplete).toBe(false);
  });

  it("a phase with no heartbeat at all is reported as uncovered from start to end", () => {
    const a = analyzeSamples({ csv: csv(), phases: PHASES.slice(0, 1), sampler: { exitedAt: null, stopRequestedAt: null } });
    expect(a.gaps).toEqual([{ phase: "prepare-0.1.3", from: at(1), to: at(10), ms: 9_000 }]);
  });

  it("an external connection is reported as observed, with its address", () => {
    const a = analyzeSamples({ csv: csv(...everySecond(0, 21), tcp(13, "160.79.104.10", 443, "Established"), tcp(14, "::1", 47613, "TimeWait")), phases: PHASES, sampler: { exitedAt: T0 + 22_000, exitCode: 0, stopRequestedAt: T0 + 21_500 } });
    expect(a.externalObserved).toBe(true);
    expect(a.external.map((c) => c.remote)).toEqual(["160.79.104.10"]);
    expect(a.statement).toMatch(/observed during sampling: yes: 160\.79\.104\.10:443 \(Established, pid 4242\)/);
  });

  it("an unreadable sample file is never read as 'none'", () => {
    const a = analyzeSamples({ csv: "time,pid,remote\n", phases: PHASES, sampler: { exitedAt: null, stopRequestedAt: null } });
    expect(a.readable).toBe(false);
    expect(a.statement).toMatch(/couldn't be read/);
  });

  it("loopback and unspecified addresses are local; anything else is external", () => {
    for (const a of ["127.0.0.1", "127.8.9.1", "::1", "::ffff:127.0.0.1", "0.0.0.0", "::", ""]) expect(isLocalAddress(a)).toBe(true);
    for (const a of ["10.0.0.5", "160.79.104.10", "fe80::1", "::ffff:8.8.8.8"]) expect(isLocalAddress(a)).toBe(false);
  });
});

describe("where the run may happen", () => {
  it("the driver refuses to start anywhere but a GitHub-hosted Windows runner, before installing or launching anything", () => {
    const out = path.join(mkdtempSync(path.join(tmpdir(), "uat-guard-")), "out");
    const env = { ...process.env, GITHUB_ACTIONS: "", RUNNER_ENVIRONMENT: "" };
    const r = spawnSync(process.execPath, [path.join(ROOT, "desktop", "uat", "upgrade-uat.mjs"), "--out", out], { env, encoding: "utf8" });
    expect(r.status).toBe(2);
    expect(r.stderr).toMatch(/Refusing to run: .* only on a GitHub-hosted Windows runner/);
    expect(existsSync(out)).toBe(false);
  });
});

describe("finding 1: separate clean checkouts and recorded commits", () => {
  const wf = readFileSync(path.join(ROOT, ".github", "workflows", "desktop-upgrade-uat.yml"), "utf8").replace(/\r\n/g, "\n");
  const steps = wf.split(/\n {6}- /).slice(1);
  const step = (title: string) => steps.find((s) => s.includes(title)) ?? "";

  it("builds 0.1.3 from 6e87cb5 and 0.1.4 from the reviewed 001c4c6, each in its own checkout", () => {
    expect(wf).toMatch(/OLD_REF: 6e87cb5ccc7c528dab38cd9f7b47e0e68f3518bb/);
    expect(wf).toMatch(/APP_REF: 001c4c6fc2f6f87db354a83d0d77fa4652cb4e04/);
    expect(step("0.1.3 application source (old)")).toMatch(/ref: \$\{\{ env\.OLD_REF \}\}\s+path: old/);
    expect(step("0.1.4 application source (new)")).toMatch(/ref: \$\{\{ env\.APP_REF \}\}\s+path: new/);
    expect(step("Build 0.1.3")).toMatch(/working-directory: old\b/);
    expect(step("Build 0.1.4")).toMatch(/working-directory: new\b/);
    expect(step("checkouts are clean before building")).toMatch(/foreach \(\$d in 'old', 'new'\)[\s\S]*status --porcelain/);
  });

  it("runs the test scripts from their own checkout, which may change no application file since 001c4c6", () => {
    expect(step("test scripts (harness)")).toMatch(/path: harness/);
    expect(step("Confirm the three commits")).toMatch(/diff --name-only \$env:APP_REF HEAD/);
    expect(step("Confirm the three commits")).toMatch(/\^\(docs\/\|tests\/\|desktop\/uat\/\|/);
    expect(step("check the installed application")).toMatch(/working-directory: harness/);
  });

  it("records both application commits and the test-script commit", () => {
    const run = step("check the installed application");
    for (const flag of ["--old-commit", "--new-commit", "--harness-commit"]) expect(run).toContain(flag);
    expect(step("Confirm the three commits")).toMatch(/"harness=\$harness"[\s\S]*"old=\$old"[\s\S]*"new=\$new"/);
  });

  it("never runs on a pull request, and never uploads an installer", () => {
    expect(wf).not.toMatch(/^\s*pull_request/m);
    expect(wf).toMatch(/push:\n\s+branches: \["uat\/windows-upgrade\/\*\*"\]/);
    expect(step("Upload results")).not.toMatch(/dist-desktop|\.exe/);
  });
});

// --- Re-review of 2327b44: three more issues ------------------------------------------------------------------------

describe("re-review issue 1: the full saved workspace is compared at each stage", () => {
  it("a duplicated holding fails, even though every holding id is still there", () => {
    const duplicated = edit((s) => s.state.holdings.push({ ...s.state.holdings[0] }));
    expect(compareWorkspaces(SAVED, duplicated).same).toBe(false);
    const checks = stageChecks("after first launch", SAVED, duplicated);
    expect(failing(checks)).toEqual(["after first launch: holdings unchanged"]);
    expect(checks.find((c) => c.name === "after first launch: holdings unchanged")?.detail).toMatch(/duplicated h_uat_equity_fund/);
  });

  it("a cleared workingDraft.scopeAccountIds fails", () => {
    const cleared = edit((s) => (s.state.workingDraft.scopeAccountIds = []));
    expect(compareWorkspaces(SAVED, cleared).same).toBe(false);
    const checks = stageChecks("after relaunch", SAVED, cleared);
    expect(failing(checks)).toEqual(["after relaunch: workingDraft unchanged"]);
    expect(checks.find((c) => c.name === "after relaunch: workingDraft unchanged")?.detail).toMatch(/workingDraft\.scopeAccountIds/);
  });

  it("every part of the saved workspace has its own check, so a change anywhere fails", () => {
    const keys = Object.keys((JSON.parse(SAVED) as { state: object }).state).sort();
    const checks = stageChecks("s", SAVED, SAVED);
    expect(checks.map((c) => c.name)).toEqual([...keys.map((k) => `s: ${k} unchanged`), "s: store version unchanged"]);
    expect(failing(checks)).toEqual([]);
    expect(failing(stageChecks("s", SAVED, edit((s) => (s.state.client.fullName = "Someone else"))))).toEqual(["s: client unchanged"]);
    expect(failing(stageChecks("s", SAVED, edit((s) => (s.state.advisor.firmName = "Another firm"))))).toEqual(["s: advisor unchanged"]);
  });

  it("a part that disappears or appears fails", () => {
    const gone = edit((s) => delete (s.state as Partial<Saved["state"]>).workingDraft);
    expect(failing(stageChecks("s", SAVED, gone))).toEqual(["s: workingDraft unchanged"]);
    const extra = edit((s) => ((s.state as Record<string, unknown>).unexpected = 1));
    expect(failing(stageChecks("s", SAVED, extra))).toEqual(["s: unexpected unchanged"]);
  });
});

const FACTS = {
  commits: { app013: "6e87cb5", app014: "001c4c6", testScripts: "harness" },
  installers: { old: { file: "old.exe", sha256: "a" }, new: { file: "new.exe", sha256: "b" } },
  runner: { os: "win25", version: "1" },
  fixtureSha256: "f",
};
/** The network part of a run: its recorded checks, its summary and the job's exit code. */
function networkOutcome(csvText: string, phases = PHASES) {
  const a = analyzeSamples({ csv: csvText, phases, sampler: { exitedAt: T0 + 22_000, exitCode: 0, stopRequestedAt: T0 + 21_500 } });
  const results: Result[] = coverageChecks(a).map((c) => ({ phase: "after", name: c.name, pass: c.pass, detail: c.detail }));
  const summary = renderSummary({ facts: FACTS, results, phases: [], halted: null, network: a });
  const coverage = results.find((r) => r.name === "network sampling covered every tested phase");
  return { a, coverage, summary, exitCode: exitCodeFor(results) };
}
const failedQuery = (s: number) => `${at(s)},error,,,,,,Get-NetTCPConnection failed: access denied`;

describe("re-review issue 2: a failed network query, or a tested phase with no successful sample, fails coverage", () => {
  it("a failed query during a tested phase fails the coverage check, the summary and the job", () => {
    const rows = everySecond(0, 21).filter((r) => !r.startsWith(at(15)));
    const o = networkOutcome(csv(...rows, failedQuery(15)));
    expect(o.coverage).toMatchObject({ pass: false, detail: expect.stringMatching(/1 failed network quer/) });
    expect(o.summary).toMatch(/Network: coverage FAILED/);
    expect(o.summary).toMatch(/\[after\] network sampling covered every tested phase/);
    expect(o.exitCode).toBe(1);
  });

  it("a short tested phase with no successful sample fails, even when no gap exceeds the limit", () => {
    const rows = [...everySecond(0, 5), ...everySecond(9, 21)];
    const o = networkOutcome(csv(...rows), [{ name: "relaunch-0.1.4", start: T0 + 5_200, end: T0 + 8_800 }]);
    expect(o.a.gaps).toEqual([]);
    expect(o.coverage).toMatchObject({ pass: false, detail: expect.stringMatching(/relaunch-0\.1\.4 had no successful sample/) });
    expect(o.summary).toMatch(/Network: coverage FAILED/);
    expect(o.exitCode).toBe(1);
  });

  it("a successful query that finds no connection is a valid sample", () => {
    const o = networkOutcome(csv(...everySecond(0, 21)));
    expect(o.a.connectionRows).toBe(0);
    expect(o.coverage).toMatchObject({ pass: true });
    expect(o.summary).not.toMatch(/coverage FAILED/);
    expect(o.summary).toMatch(/Network:\*\* External TCP connections observed during sampling: none .* Coverage was complete/);
    expect(o.exitCode).toBe(0);
  });

  it("the sampler tells a failed query from one that found nothing, instead of silencing both", () => {
    const ps1 = readFileSync(path.join(ROOT, "desktop", "uat", "net-sampler.ps1"), "utf8");
    expect(ps1).not.toMatch(/Get-NetTCPConnection[^\n]*SilentlyContinue/);
    expect(ps1).not.toMatch(/Get-Process[^\n]*SilentlyContinue/);
    expect(ps1).toMatch(/Get-NetTCPConnection[^\n]*-ErrorAction Stop/);
    expect(ps1).toMatch(/ObjectNotFound/);
  });
});

/** The plan's phases with fake steps, under the real runner: which steps ran, and what was kept. */
function planWorld(prepare: (ctx: PlanContext) => void | Promise<void>, opts: { failPrepareCheck?: boolean } = {}) {
  const w = world();
  const ran: string[] = [];
  const steps: Record<string, (signal: AbortSignal, ctx: PlanContext) => unknown> = Object.fromEntries(PLAN.map((p) => [p.step, () => void ran.push(p.step)]));
  steps.prepare013 = async (_signal, ctx) => {
    ran.push("prepare013");
    if (opts.failPrepareCheck) w.records.push({ phase: "prepare-0.1.3", name: "closed cleanly when asked", pass: false, detail: "exit timeout" });
    await prepare(ctx);
  };
  const ctx: PlanContext = { savedBy013: null, fixture: SAVED, failedChecks: (phase: string) => w.records.filter((r) => r.phase === phase && r.pass === false).map((r) => r.name) };
  return { w, ran, steps, ctx, go: () => runUpgradePlan({ runner: w.runner, steps, ctx, limits: { install: 1_000, phase: 1_000 } }) };
}
const AFTER_PREPARE = ["upgrade-to-0.1.4", "first-launch-0.1.4", "relaunch-0.1.4", "recovery-from-previous-copy", "unreadable-workspace"];

describe("re-review issue 3: the 0.1.4 installer needs a saved and validated 0.1.3 workspace first", () => {
  it("when 0.1.3 saved nothing, the installer is never run, the evidence is kept and every dependent phase is not run", async () => {
    const p = planWorld(() => {
      throw new Error("the app window never opened");
    });
    await p.go();
    expect(p.ran).toEqual(["install013", "prepare013"]);
    expect(p.w.runner.phases.filter((x) => AFTER_PREPARE.includes(x.name)).map((x) => x.status)).toEqual(AFTER_PREPARE.map(() => "not run"));
    expect(p.w.evidence.map((e) => e.phase)).toContain("0.1.3 workspace saved and validated");
    expect(p.w.evidence.find((e) => e.phase === "0.1.3 workspace saved and validated")?.info.reason).toMatch(/0\.1\.3 saved no workspace/);
  });

  it("a workspace 0.1.3 saved that doesn't match the fixture stops the upgrade", async () => {
    const p = planWorld((ctx) => void (ctx.savedBy013 = edit((s) => s.state.holdings.pop())));
    await p.go();
    expect(p.ran).not.toContain("upgrade014");
    expect(p.w.runner.halted?.reason).toMatch(/holdings/);
  });

  it("an unreadable saved workspace stops the upgrade", async () => {
    const p = planWorld((ctx) => void (ctx.savedBy013 = "{ not a workspace"));
    await p.go();
    expect(p.ran).not.toContain("upgrade014");
    expect(p.w.runner.halted?.reason).toMatch(/not a saved workspace|JSON/);
  });

  it("a 0.1.3 phase with a failed check (here: it didn't close cleanly) stops the upgrade, even with a good file", async () => {
    const p = planWorld((ctx) => void (ctx.savedBy013 = SAVED), { failPrepareCheck: true });
    await p.go();
    expect(p.ran).not.toContain("upgrade014");
    expect(p.w.runner.halted?.reason).toMatch(/closed cleanly when asked/);
  });

  it("a saved, validated workspace lets the upgrade and every later phase run", async () => {
    const p = planWorld((ctx) => void (ctx.savedBy013 = SAVED));
    await p.go();
    expect(p.ran).toEqual(PLAN.map((x) => x.step));
    expect(p.w.runner.halted).toBeNull();
    expect(p.w.records).toContainEqual(expect.objectContaining({ phase: "0.1.3 workspace saved and validated", pass: true }));
  });
});
