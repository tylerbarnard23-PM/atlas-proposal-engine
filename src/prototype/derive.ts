import { answerValue, missingDetailsOf, questionStatus } from "@/engines/clientDiscovery";
import { readinessOf, shareChecks, type ReadinessTask } from "./engine";
import { proposalStatus, shareChanged, type ProtoState } from "./store";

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
      return !!s.proposal.approvedAt;
    case "deliver":
      return s.delivery.status === "done";
  }
}

export interface NextAction {
  label: string;
  stage: Stage;
  /** An element id on that stage to bring into view. */
  anchor?: string;
}

/** The one next action for the engagement (each stage page leads with it). */
export function nextAction(s: ProtoState): NextAction {
  if (s.imports.status !== "done") return { label: "Upload statements", stage: "portfolio", anchor: "upload" };
  if (s.discrepancy === "open") return { label: "Resolve the IRA difference", stage: "portfolio", anchor: "discrepancy" };
  if (!s.holdingsConfirmed) return { label: "Confirm holdings", stage: "portfolio", anchor: "confirm" };
  if (!discoveryProgress(s).coreDone && !s.discoveryTouched) return { label: "Complete discovery", stage: "client", anchor: "discovery" };
  if (!s.proposal.strategy) {
    const required = shareChecks(s.ws, { discrepancyOpen: false }).filter((c) => c.level === "required");
    if (required.length) return { label: `Resolve ${required.length} item${required.length === 1 ? "" : "s"} before sharing`, stage: "proposal", anchor: "checks" };
    if (s.connection.status !== "connected") return { label: s.connection.status === "expired" ? "Reconnect Claude" : "Connect Claude", stage: "proposal", anchor: "claude" };
    if (s.share.status !== "saved" || shareChanged(s)) return { label: s.share.revision > 0 ? "Share the update with Claude" : "Review and share with Claude", stage: "proposal", anchor: "share" };
    if (s.claude.phase === "question") return { label: "Answer Claude's question", stage: "proposal", anchor: "question" };
    return { label: "Ask Claude for the proposal", stage: "proposal", anchor: "claude" };
  }
  if (!s.proposal.approvedAt) return { label: "Review and approve the proposal", stage: "proposal", anchor: "review" };
  if (s.delivery.status !== "done") return { label: s.delivery.versionApprovedAt ? "Generate the client proposal" : readinessOf(s.ws, new Date()).ready ? "Approve version 1" : "Resolve delivery requirements", stage: "deliver", anchor: "deliver" };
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
export { proposalStatus, shareChanged };
