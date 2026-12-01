import type { AgentContext } from "@/copilot/context";

// #123 (Codex review of #125, finding 4): where a Use in Claude review link (/copilot?share=<id>) stands, from what the
// server returned for this browser and what this tab holds. Only "ok" loads the proposal into the page.

export type ShareState =
  | { state: "loading" | "gone" | "waiting" | "ok" | "other_engagement" | "in_sample" | "outside_sample" }
  | { state: "other_alternative"; alternativeId: string; exists: boolean };

export interface OpenedShareLike {
  result: unknown | null;
  engagement: AgentContext & { fromSample?: boolean };
}

export function shareStateFor(
  r: OpenedShareLike | null,
  here: { clientId: string; alternativeId: string; sampleMode: boolean; alternativeIds: string[] }
): ShareState {
  if (!r) return { state: "gone" };
  if (!r.result) return { state: "waiting" };
  const e = r.engagement;
  if (!!e.fromSample !== here.sampleMode) return { state: e.fromSample ? "in_sample" : "outside_sample" };
  if (e.clientId !== here.clientId) return { state: "other_engagement" };
  if (e.alternativeId !== here.alternativeId) return { state: "other_alternative", alternativeId: e.alternativeId, exists: here.alternativeIds.includes(e.alternativeId) };
  return { state: "ok" };
}
