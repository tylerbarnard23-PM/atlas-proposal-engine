import { answerValue, missingDetailsOf, questionStatus } from "@/engines/clientDiscovery";
import { readinessOf, shareChecks, type ReadinessTask } from "./engine";
import { latestVersion, proposalStale, proposalStatus, questionState, shareChanged, versionCurrent, type ProtoState } from "./store";

// Redesign prototype: what each screen derives from the state. Readiness and checks come from the engines (engine.ts).

export type Stage = "client" | "portfolio" | "proposal" | "deliver";
export const STAGES: { id: Stage; label: string }[] = [
  { id: "client", label: "Client" },
  { id: "portfolio", label: "Portfolio" },
  { id: "proposal", label: "Proposal" },
  { id: "deliver", label: "Deliver" },
];
export const path = (stage: Stage) => `/prototype/okafor/${stage}`;

export const DISCOVERY_CORE = ["objectives", "timeHorizon", "liquidity", "lossWillingness", "lossAbility", "taxSensitivity"] as const;

export function discoveryProgress(s: ProtoState) {
  const c = s.ws.client;
  const all = ["objectives", "timeHorizon", "liquidity", "income", "lossWillingness", "lossAbility", "taxSensitivity", "securitiesToRetain", "restrictedInvestments"] as const;
  const answered = all.filter((q) => answerValue(c, q) != null).length;
  return { answered, total: all.length, coreDone: DISCOVERY_CORE.every((q) => answerValue(c, q) != null) && missingDetailsOf(c).length === 0 };
}

export function stageDone(s: ProtoState, stage: Stage): boolean {
  switch (stage) {
    case "portfolio":
      return s.imports.status === "done" && s.discrepancy !== "open" && s.holdingsConfirmed;
    case "client":
      return discoveryProgress(s).coreDone;
    case "proposal":
      return !!s.proposal.approvedAt && !proposalStale(s);
    case "deliver":
      return versionCurrent(s) && !!latestVersion(s)?.generatedAt;
  }
}

export interface NextAction {
  label: string;
  stage: Stage;
  /** An element id on that stage to bring into view. */
  anchor?: string;
}

/**
 * The one next action for the engagement (each stage page leads with it). It reads the same derived states as the
 * status, the question card and the timeline (questionState, proposalStale, versionCurrent), so they agree.
 */
export function nextAction(s: ProtoState): NextAction {
  if (s.imports.status !== "done") return { label: "Upload statements", stage: "portfolio", anchor: "upload" };
  if (s.discrepancy === "open") return { label: "Resolve the IRA difference", stage: "portfolio", anchor: "discrepancy" };
  if (!s.holdingsConfirmed) return { label: "Confirm holdings", stage: "portfolio", anchor: "confirm" };
  if (!discoveryProgress(s).coreDone && !s.discoveryTouched) return { label: "Complete discovery", stage: "client", anchor: "discovery" };
  const q = questionState(s);
  if (!s.proposal.strategy) {
    const required = shareChecks(s.ws, { discrepancyOpen: false }).filter((c) => c.level === "required");
    // An open question is answered on its card, which checks the answer before anything is shared.
    if (q === "open") return { label: "Answer Claude's question", stage: "proposal", anchor: "question" };
    if (required.length) return { label: `Resolve ${required.length} item${required.length === 1 ? "" : "s"} before sharing`, stage: "proposal", anchor: "checks" };
    if (s.connection.status !== "connected") return { label: s.connection.status === "expired" ? "Reconnect Claude" : "Connect Claude", stage: "proposal", anchor: "claude" };
    if (s.share.status !== "saved" || shareChanged(s)) return { label: s.share.status === "failed" ? "Share the update again" : s.share.revision > 0 ? "Share the update with Claude" : "Review and share with Claude", stage: "proposal", anchor: "share" };
    if (s.claude.refused && s.claude.refused.revision === s.share.revision) return { label: "Change the engagement, then share again", stage: "proposal", anchor: "claude" };
    return { label: "Continue in Claude", stage: "proposal", anchor: q === "answer_shared" ? "question" : "continue" };
  }
  if (!s.proposal.approvedAt) return { label: "Review and approve the proposal", stage: "proposal", anchor: "review" };
  if (proposalStale(s)) {
    if (s.share.status === "saved" && !shareChanged(s) && s.share.readRevision !== s.share.revision) return { label: "Continue in Claude", stage: "proposal", anchor: "continue" };
    return { label: "Review what changed", stage: "proposal", anchor: "changed" };
  }
  const v = latestVersion(s);
  if (!versionCurrent(s)) return { label: readinessOf(s.ws, new Date()).ready ? `Approve version ${(v?.n ?? 0) + 1}` : "Resolve delivery requirements", stage: "deliver", anchor: "deliver" };
  if (!v!.generatedAt) return { label: `Generate version ${v!.n} documents`, stage: "deliver", anchor: "deliver" };
  if (s.connection.status === "connected") return { label: "Stop sharing with Claude", stage: "deliver", anchor: "stop" };
  return { label: "Present to the clients", stage: "deliver", anchor: "present" };
}

export const TASK_LABEL: Record<ReadinessTask, string> = { client: "Client", portfolio: "Portfolio", proposal: "Proposal", firm: "Firm settings" };

/** The one readiness count, grouped by task (shared evaluator). */
export function readiness(s: ProtoState) {
  const r = readinessOf(s.ws, new Date());
  const groups = (Object.keys(TASK_LABEL) as ReadinessTask[]).map((t) => ({ task: t, items: r.open.filter((c) => c.task === t) })).filter((g) => g.items.length > 0);
  return { ...r, groups };
}

export const retainReviewed = (s: ProtoState) => questionStatus(s.ws.client, "securitiesToRetain") === "reviewed";
export { proposalStatus, questionState, shareChanged };
