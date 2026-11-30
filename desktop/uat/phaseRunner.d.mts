// Types for phaseRunner.mjs (the repository's TypeScript doesn't read JavaScript), used by tests/uatHarness.test.ts.
export class FatalPhaseError extends Error {
  readonly fatal: true;
  constructor(message: string);
}
export class PhaseStopped extends Error {
  constructor(reason: string);
}
export function throwIfStopped(signal?: AbortSignal): void;
export interface FailureEvidence {
  status: string;
  reason: string;
  runningAtFailure: string[];
  stillRunning: string[];
  codeFinished: boolean;
  at: string;
  [extra: string]: unknown;
}
export interface RunnerDeps {
  record: (phase: string, name: string, pass: boolean | null, detail?: unknown) => unknown;
  onPhase?: (name: string) => void;
  listProcesses: () => string[] | Promise<string[]>;
  killAll: (reason: string) => unknown;
  preserveEvidence: (phase: string, info: FailureEvidence) => unknown;
  sleep: (ms: number) => Promise<unknown>;
  now?: () => number;
  drainMs?: number;
  log?: (s: string) => void;
}
export interface GateResult {
  ok: boolean;
  detail?: string;
  reasons?: string[];
  evidence?: Record<string, unknown>;
}
export interface PhaseRecord {
  name: string;
  status: string;
  start: number | null;
  end: number | null;
}
export function createRunner(deps: RunnerDeps): {
  run(name: string, fn: (signal: AbortSignal) => unknown, opts: { ms: number }): Promise<{ status: string; reason?: string | null }>;
  gate(name: string, evaluate: () => GateResult | Promise<GateResult>): Promise<GateResult>;
  readonly phases: PhaseRecord[];
  readonly halted: { phase: string; reason: string } | null;
};
