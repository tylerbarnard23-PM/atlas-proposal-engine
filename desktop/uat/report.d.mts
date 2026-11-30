// Types for report.mjs (the repository's TypeScript doesn't read JavaScript), used by tests/uatHarness.test.ts.
export interface Result {
  phase: string;
  name: string;
  pass: boolean | null;
  detail: string;
}
export function checksOf(results: Result[]): Result[];
export function exitCodeFor(results: Result[]): 0 | 1;
export function renderSummary(input: {
  facts: { commits: { app013: string; app014: string; testScripts: string }; installers: { old: { file: string; sha256: string }; new: { file: string; sha256: string } }; runner?: { os?: string | null; version?: string | null }; fixtureSha256: string };
  results: Result[];
  phases: { name: string; status: string }[];
  halted: { phase: string; reason: string } | null;
  network: { statement: string; coverageComplete: boolean };
}): string;
