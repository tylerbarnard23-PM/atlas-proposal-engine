// Private UAT 0.1.3 -> 0.1.4 (#119): the order of the upgrade run's phases and the prerequisite between them. The
// driver (upgrade-uat.mjs) supplies each phase's steps; tests/uatHarness.test.ts supplies fakes, so the order and its
// prerequisite are tested without installing or launching anything.
//
// The 0.1.4 installer runs only after 0.1.3 has saved a workspace that validates: the 0.1.3 phase completed with no
// failed check (it closed cleanly, among others), and the file it left is a saved workspace equal, part by part, to
// the fixture it was given. Otherwise the evidence is kept and every later phase is recorded as not run.

import { stageChecks } from "./workspaceCompare.mjs";

/** The phases, in order, with the step each runs and its time limit. */
export const PLAN = [
  { name: "install-0.1.3", step: "install013", limit: "install" },
  { name: "prepare-0.1.3", step: "prepare013", limit: "phase" },
  { name: "upgrade-to-0.1.4", step: "upgrade014", limit: "install" },
  { name: "first-launch-0.1.4", step: "firstLaunch014", limit: "phase" },
  { name: "relaunch-0.1.4", step: "relaunch014", limit: "phase" },
  { name: "recovery-from-previous-copy", step: "recovery014", limit: "phase" },
  { name: "unreadable-workspace", step: "unreadable014", limit: "phase" },
];

/** The prerequisite checked after prepare-0.1.3, before the 0.1.4 installer. */
export const SAVED_013_GATE = "0.1.3 workspace saved and validated";
const GATE_AFTER = "prepare-0.1.3";

/**
 * Whether 0.1.3 left a workspace the upgrade may start from. ctx.savedBy013: the file's text (null when none was
 * read). ctx.fixture: the workspace 0.1.3 was given. ctx.failedChecks(phase): names of that phase's failed checks.
 */
export function validateSaved013({ ctx, prepareStatus }) {
  const reasons = [];
  if (prepareStatus !== "completed") reasons.push(`prepare-0.1.3 ${prepareStatus ?? "did not run"}`);
  const failed = ctx.failedChecks?.(GATE_AFTER) ?? [];
  if (failed.length) reasons.push(`prepare-0.1.3 had failed checks: ${failed.join(", ")}`);
  if (typeof ctx.savedBy013 !== "string") reasons.push("0.1.3 saved no workspace");
  else if (typeof ctx.fixture !== "string") reasons.push("no fixture to validate against");
  else for (const c of stageChecks("saved by 0.1.3", ctx.fixture, ctx.savedBy013)) if (!c.pass) reasons.push(`${c.name}: ${c.detail}`);
  return {
    ok: reasons.length === 0,
    reasons,
    detail: "0.1.3 closed cleanly and saved a workspace equal to the fixture, every part",
    evidence: { attachments: { "saved-by-0.1.3.workspace.json": typeof ctx.savedBy013 === "string" ? ctx.savedBy013 : "(none was saved or read)" }, dataDirs: ctx.dataDirs ?? [] },
  };
}

/**
 * runner: from phaseRunner.mjs. steps: { [step]: (signal, ctx) => Promise }. ctx: shared state the steps fill in
 * (see validateSaved013). limits: { install, phase } in ms.
 */
export async function runUpgradePlan({ runner, steps, ctx, limits }) {
  for (const p of PLAN) {
    const r = await runner.run(p.name, (signal) => steps[p.step](signal, ctx), { ms: limits[p.limit] });
    if (p.name === GATE_AFTER) await runner.gate(SAVED_013_GATE, () => validateSaved013({ ctx, prepareStatus: r.status }));
  }
}
