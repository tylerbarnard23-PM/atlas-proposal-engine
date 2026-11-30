// Types for workspaceCompare.mjs (the repository's TypeScript doesn't read JavaScript), used by tests/uatHarness.test.ts.
export const WORKING_PARTS: readonly ["accounts", "holdings", "recommendations", "snapshots"];
export type WorkingPart = (typeof WORKING_PARTS)[number];
export function canonical(v: unknown): string;
export function workingWorkspace(saved: string | object): { storeVersion: number } & Record<WorkingPart, unknown[]>;
export interface ListComparison {
  before: number;
  after: number;
  missing: string[];
  added: string[];
  changed: string[];
  reordered: boolean;
  same: boolean;
}
export function compareList(before: unknown[], after: unknown[]): ListComparison;
export interface WorkspaceComparison {
  parts: Record<WorkingPart, ListComparison>;
  storeVersion: { before: number; after: number; same: boolean };
  same: boolean;
}
export function compareWorkspaces(before: string | object, after: string | object): WorkspaceComparison;
export function describePart(part: string, x: ListComparison): string;
export function describeComparison(c: WorkspaceComparison): string;
export function stageChecks(stage: string, before: string | object, after: string | object): { name: string; pass: boolean; detail: string }[];
