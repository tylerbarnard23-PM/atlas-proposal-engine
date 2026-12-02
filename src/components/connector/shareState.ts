import { alternativeOf, localRef, type ShareEngagement } from "@/copilot/connectorMask";

// #123 (Codex review of #125, finding 4): where a Use in Claude review link (/copilot?share=<id>) stands, from what the
// server returned for this browser and what this tab holds. Only "ok" loads the proposal into the page.

export type ShareState =
  | { state: "loading" | "gone" | "waiting" | "ok" | "unmatched" | "other_engagement" | "in_sample" | "outside_sample" }
  | { state: "other_alternative"; alternativeId: string; exists: boolean };

export interface OpenedShareLike {
  result: unknown | null;
  engagement: ShareEngagement;
}

export function shareStateFor(
  r: OpenedShareLike | null,
  here: { clientId: string; alternativeId: string; sampleMode: boolean; alternativeIds: string[] }
): ShareState {
  if (!r) return { state: "gone" };
  if (!r.result) return { state: "waiting" };
  const e = r.engagement;
  if (!!e.fromSample !== here.sampleMode) return { state: e.fromSample ? "in_sample" : "outside_sample" };
  // A masked share is compared through its own share-scoped IDs (Codex re-review of #125, finding 2).
  const ref = localRef(e, here);
  if (e.clientId !== ref.clientId) return { state: "other_engagement" };
  if (e.alternativeId !== ref.alternativeId) {
    const other = alternativeOf(e, here.alternativeIds);
    return { state: "other_alternative", alternativeId: other ?? e.alternativeId, exists: !!other };
  }
  return { state: "ok" };
}
