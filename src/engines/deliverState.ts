import type { PdfGenerationJob } from "@/domain/types";
import type { ReadinessView } from "@/engines/readinessTasks";
import { issuedClientProposal } from "@/engines/pdfDocuments";

// Task 7b: what the readiness pill, the Deliver marker, each version's status and the next action agree on. The latest
// approved version, whether the working proposal still matches it (snapshotStatus, passed in) and whether its client
// proposal was issued (the typed PDF history). Nothing is stored.

export interface LatestVersion {
  id: string;
  version: number;
  /** The working proposal still matches the version. */
  current: boolean;
  /** The version's client proposal was issued (a succeeded final client proposal, never the advisor record). */
  finalIssued: boolean;
}

export function latestVersionFacts<S extends { id: string; version: number }>(snapshots: S[], history: PdfGenerationJob[], matches: (s: S) => boolean): LatestVersion | null {
  const top = snapshots.reduce<S | null>((a, s) => (!a || s.version > a.version ? s : a), null);
  if (!top) return null;
  return { id: top.id, version: top.version, current: matches(top), finalIssued: !!issuedClientProposal(history, top.id) };
}

/** The top bar's pill: the readiness count while work is left, then the version step the next action names. */
export function readinessPillState(view: Pick<ReadinessView, "ready" | "count">, latest: LatestVersion | null): { tone: "warning" | "positive"; text: string } {
  if (!view.ready) return { tone: "warning", text: `Final PDF: ${view.count} to resolve` };
  if (!latest || !latest.current) return { tone: "positive", text: `Ready to approve version ${(latest?.version ?? 0) + 1}` };
  if (!latest.finalIssued) return { tone: "positive", text: `Ready to issue version ${latest.version}` };
  return { tone: "positive", text: `Version ${latest.version} issued` };
}
