import { stageHref, type Stage } from "@/lib/legacyRoutes";
import { READINESS_STAGES, type ReadinessView } from "./readinessTasks";

// Task 3: the one next action on every engagement screen. It reads the readiness view every surface shares (Task 2)
// and the approved versions; it adds no rule and changes no gate.

export interface NextAction {
  label: string;
  href: string;
  stage: Stage | null;
}

export interface NextActionInput {
  holdings: number;
  view: ReadinessView;
  /** The latest approved version: whether the workspace still matches it, and whether its final PDF was issued. */
  latest: { id: string; version: number; current: boolean; finalIssued: boolean } | null;
}

export function nextAction({ holdings, view, latest }: NextActionInput): NextAction {
  if (holdings === 0) return { label: "Upload the client's statements", href: "/onboarding", stage: "portfolio" };
  const first = READINESS_STAGES.map((st) => view.byStage[st][0]).find(Boolean);
  if (first) return { label: first.todo, href: stageHref(first.href), stage: first.stage };
  if (!latest || !latest.current) return { label: `Approve version ${(latest?.version ?? 0) + 1}`, href: "/engagement/deliver/review#approve-version", stage: "deliver" };
  if (!latest.finalIssued) return { label: `Issue the final PDF for version ${latest.version}`, href: "/engagement/deliver/review#approved-versions", stage: "deliver" };
  return { label: `Present version ${latest.version}`, href: `/meeting/${latest.id}`, stage: "deliver" };
}
