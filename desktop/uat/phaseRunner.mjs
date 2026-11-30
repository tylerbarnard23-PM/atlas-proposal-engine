// Private UAT 0.1.3 -> 0.1.4 (#119): runs the upgrade run's phases one at a time, with a watchdog.
// No Electron or Windows calls of its own: the driver passes them in, and tests/uatHarness.test.ts passes fakes.
//
// When a phase overruns, fails to install, or throws:
//   1. its work is told to stop (its AbortSignal), and what was running is listed first;
//   2. every process the run owns is ended (Stratovell, its installers and uninstallers);
//   3. the run waits, for a bounded time, for the phase's own code to finish;
//   4. the failure evidence is kept (what was running, the logs and the data folders it used);
//   5. the run halts when the phase overran, an installation failed, the phase's code is still going, or a
//      process is still running. Every later phase is then recorded as not run, so no phase can start while
//      earlier work may still be running, and none runs on a broken installation.
// A check that fails inside a phase that finished normally is recorded and the run carries on.
//
// A gate is a prerequisite between phases (for example: 0.1.3 saved a workspace and it validates). If it fails,
// its evidence is kept and the run halts, so every phase that depends on it is recorded as not run.

/** An installation (or another step later phases depend on) failed: the run must not continue. */
export class FatalPhaseError extends Error {
  constructor(message) {
    super(message);
    this.name = "FatalPhaseError";
    this.fatal = true;
  }
}

/** Raised by the work of a phase that was told to stop. */
export class PhaseStopped extends Error {
  constructor(reason) {
    super(`stopped: ${reason}`);
    this.name = "PhaseStopped";
  }
}

/** Throws when the phase was told to stop: call between the steps of a phase. */
export function throwIfStopped(signal) {
  if (signal?.aborted) throw new PhaseStopped(String(signal.reason ?? "the phase was stopped"));
}

/**
 * deps:
 *   record(phase, name, pass, detail)        records one check
 *   onPhase(name)                            the driver's current phase
 *   listProcesses() -> string[]              processes the run owns that are still running
 *   killAll(reason)                          ends them (forced)
 *   preserveEvidence(phase, info)            keeps the evidence of a failed phase
 *   sleep(ms), now()                         time (fakes in tests)
 *   drainMs                                  how long to wait for a stopped phase's code to finish
 */
export function createRunner(deps) {
  const { record, onPhase = () => {}, listProcesses, killAll, preserveEvidence, sleep, now = () => Date.now(), drainMs = 60_000, log = () => {} } = deps;
  const phases = [];
  let halted = null;

  async function run(name, fn, { ms }) {
    onPhase(name);
    if (halted) {
      record(name, "phase not run", false, `halted after ${halted.phase}: ${halted.reason}`);
      phases.push({ name, status: "not run", start: null, end: null });
      return { status: "not run" };
    }
    log(`\n== ${name}`);
    const start = now();
    const controller = new AbortController();
    let settled = false;
    const work = Promise.resolve()
      .then(() => fn(controller.signal))
      .then(
        () => ({ kind: "ok" }),
        (error) => ({ kind: "error", error })
      )
      .finally(() => (settled = true));
    let timer;
    const timeout = new Promise((done) => (timer = setTimeout(() => done({ kind: "timeout" }), ms)));
    const outcome = await Promise.race([work, timeout]);
    clearTimeout(timer);

    let status = "completed";
    let reason = null;
    if (outcome.kind === "timeout") {
      status = "timed out";
      reason = `the phase overran ${Math.round(ms / 1000)} s`;
    } else if (outcome.kind === "error") {
      status = outcome.error?.fatal ? "failed (fatal)" : "failed";
      reason = outcome.error?.message ?? String(outcome.error);
    }

    if (status !== "completed") {
      record(name, "phase completed", false, reason);
      controller.abort(reason);
      const runningAtFailure = await listProcesses();
      await killAll(`${name}: ${reason}`);
      if (!settled) await Promise.race([work, sleep(drainMs)]);
      const stillRunning = await listProcesses();
      await preserveEvidence(name, { status, reason, runningAtFailure, stillRunning, codeFinished: settled, at: new Date(now()).toISOString() });
      if (status === "timed out" || status === "failed (fatal)" || !settled || stillRunning.length) {
        halted = { phase: name, reason: [reason, !settled && "its code was still running", stillRunning.length && `still running: ${stillRunning.join(", ")}`].filter(Boolean).join("; ") };
        record(name, "later phases halted", false, halted.reason);
      }
    } else {
      // A phase that finished normally must have closed what it started; anything left is ended and noted.
      const left = await listProcesses();
      if (left.length) {
        record(name, "nothing left running at the end of the phase", false, left.join(", "));
        await killAll(`${name}: left running`);
        const after = await listProcesses();
        if (after.length) {
          halted = { phase: name, reason: `still running after the phase: ${after.join(", ")}` };
          record(name, "later phases halted", false, halted.reason);
        }
      }
    }
    phases.push({ name, status, start, end: now() });
    return { status, reason };
  }

  /** evaluate() -> { ok, detail?, reasons?, evidence? }. A failed gate keeps its evidence and halts the run. */
  async function gate(name, evaluate) {
    onPhase(name);
    if (halted) {
      record(name, name, false, `not checked: halted after ${halted.phase}`);
      phases.push({ name, status: "not run", start: null, end: null });
      return { ok: false };
    }
    let r;
    try {
      r = await evaluate();
    } catch (err) {
      r = { ok: false, reasons: [`the check itself failed: ${err?.message ?? err}`] };
    }
    const reason = (r.reasons ?? []).join("; ");
    record(name, name, r.ok, r.ok ? (r.detail ?? "") : reason);
    if (!r.ok) {
      const running = await listProcesses();
      await preserveEvidence(name, { status: "prerequisite failed", reason, runningAtFailure: running, stillRunning: running, codeFinished: true, at: new Date(now()).toISOString(), ...(r.evidence ?? {}) });
      halted = { phase: name, reason };
      record(name, "later phases halted", false, reason);
    }
    phases.push({ name, status: r.ok ? "passed" : "failed", start: null, end: null });
    return r;
  }

  return {
    run,
    gate,
    phases,
    get halted() {
      return halted;
    },
  };
}
