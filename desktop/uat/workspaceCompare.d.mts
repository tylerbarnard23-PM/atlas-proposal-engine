// Types for workspaceCompare.mjs (the repository's TypeScript doesn't read JavaScript), used by tests/uatHarness.test.ts.
export const WORKING_PARTS: readonly ["accounts", "holdings", "recommendations", "snapshots", "workingDraft"];
export function canonical(v: unknown): string;
export function savedRecord(saved: string | object): { state: Record<string, unknown>; version: number };
export function workingWorkspace(saved: string | object): { storeVersion: number } & Record<(typeof WORKING_PARTS)[number], unknown>;
export interface ListComparison {
  kind: "list";
  before: number;
  after: number;
  missing: string[];
  added: string[];
  changed: string[];
  duplicated: string[];
  reordered: boolean;
  same: boolean;
}
export type PartComparison = ListComparison | { kind: "value"; same: boolean; paths: string[] } | { kind: "presence"; same: boolean; present: { before: boolean; after: boolean } };
export function compareList(before: unknown[], after: unknown[]): ListComparison;
export function differingPaths(before: unknown, after: unknown, prefix?: string, limit?: number): string[];
export function comparePart(name: string, before: unknown, after: unknown): PartComparison;
export interface WorkspaceComparison {
  parts: Record<string, PartComparison>;
  storeVersion: { before: number; after: number; same: boolean };
  same: boolean;
}
export function compareWorkspaces(before: string | object, after: string | object): WorkspaceComparison;
export function describePart(part: string, x: PartComparison): string;
export function describeComparison(c: WorkspaceComparison): string;
export function stageChecks(stage: string, before: string | object, after: string | object): { name: string; pass: boolean; detail: string }[];
