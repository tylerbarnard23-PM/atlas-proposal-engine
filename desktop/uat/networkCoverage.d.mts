// Types for networkCoverage.mjs (the repository's TypeScript doesn't read JavaScript), used by tests/uatHarness.test.ts.
export const CSV_HEADER: string;
export interface Connection {
  at: number;
  pid: number;
  local: string;
  localPort: number;
  remote: string;
  remotePort: number;
  state: string;
}
export function parseSamples(csv: string): { ok: boolean; error?: string; heartbeats: number[]; connections: Connection[]; errors: { at: number; detail: string }[] };
export function isLocalAddress(addr: string): boolean;
export interface Gap {
  phase: string;
  from: string;
  to: string;
  ms: number;
}
export function coverageGaps(heartbeats: number[], phase: { name: string; start: number | string; end: number | string }, maxGapMs: number): Gap[];
export function analyzeSamples(input: {
  csv: string;
  phases: { name: string; start: number | string | null; end: number | string | null }[];
  sampler: { exitedAt: number | string | null; exitCode?: number | null; stopRequestedAt: number | string | null };
  maxGapMs?: number;
}): {
  readable: boolean;
  heartbeats: number;
  connectionRows: number;
  samplerErrors: { at: number; detail: string }[];
  failedQueries: { at: number; detail: string }[];
  phasesWithoutSamples: string[];
  problems: string[];
  earlyExit: { at: string; code: number | null } | null;
  gaps: Gap[];
  external: Connection[];
  externalObserved: boolean;
  coverageComplete: boolean;
  statement: string;
};
export function coverageChecks(a: ReturnType<typeof analyzeSamples>): { name: string; pass: boolean | null; detail: string }[];
