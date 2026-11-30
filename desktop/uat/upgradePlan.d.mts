// Types for upgradePlan.mjs (the repository's TypeScript doesn't read JavaScript), used by tests/uatHarness.test.ts.
import type { createRunner } from "./phaseRunner.mjs";
export const PLAN: readonly { name: string; step: string; limit: "install" | "phase" }[];
export interface PlanContext {
  savedBy013: string | null;
  fixture?: string;
  failedChecks?: (phase: string) => string[];
  dataDirs?: string[];
  upgradedCopy?: string | null;
  [key: string]: unknown;
}
export const SAVED_013_GATE: string;
export function validateSaved013(input: { ctx: PlanContext; prepareStatus: string | undefined }): { ok: boolean; reasons: string[]; detail: string; evidence: Record<string, unknown> };
export function runUpgradePlan(input: {
  runner: ReturnType<typeof createRunner>;
  steps: Record<string, (signal: AbortSignal, ctx: PlanContext) => unknown>;
  ctx: PlanContext;
  limits: { install: number; phase: number };
}): Promise<void>;
