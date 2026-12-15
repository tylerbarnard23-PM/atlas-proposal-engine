// PR 7 (docs/roadmap/RECOMMENDATION_EXPERIENCE.md): an approved strategy's reasoning as the advisor record prints it.
// The cited answers and facts are named from the version's own frozen inputs, through the same register Claude's tools
// read (citableFacts), so a fact that changed between Claude's decision and the approval is never named as if it hadn't.
// Claude's own words (assumptions, judgement, trade-offs, uncertainties) are carried as given and kept apart from facts.
// Refs, hashes and IDs never leave this module.
import type { AllocationCitations, CitedRef, Recommendation, WorkingDraft } from "@/domain/types";
import { citableFacts, citedFact, subjectName, unnamedFact, type FactViews } from "./citations";
import type { CopilotSnapshot } from "./snapshot";

export interface RecordReasoning {
  title: string;
  rationale: string;
  /** An alternative Claude considered, in its words. */
  alternative: string | null;
  /** Whether Claude cited evidence by reference (a decision before PR 5c has none). */
  cited: boolean;
  basis: { name: string; supports: string }[];
  groups: {
    /** The group's approved actions in this version, by title. */
    actions: string[];
    evidence: string[];
    objective: string | null;
    assumptions: string[];
    judgement: string | null;
    tradeOffs: string | null;
    unresolved: string[];
  }[];
  /** Groups Claude proposed with this strategy that aren't in this version. */
  notInVersion: number;
  uncertainties: string[];
}

/** The version's inputs as the evidence register reads them, with the version's own scope as the working draft. */
export type ReasoningInputs = Omit<CopilotSnapshot, "workingDraft" | "alternatives" | "share" | "approvedEntries"> & { scopeAccountIds: string[] | null; approvedAt: string };

export function recordReasoning(inputs: ReasoningInputs, approved: Recommendation[]): RecordReasoning[] {
  const strategies = approved.filter((r) => r.allocationStrategy);
  if (strategies.length === 0) return [];
  const draft: WorkingDraft = { id: "record", name: "", scopeAccountIds: inputs.scopeAccountIds, memberIds: approved.map((r) => r.id), targets: {}, inputBasis: null, createdAt: inputs.approvedAt, updatedAt: inputs.approvedAt };
  const { scopeAccountIds: _scope, approvedAt, ...snapshot } = inputs;
  void _scope;
  const viewOf = (share: AllocationCitations["sharedAs"]) => citableFacts({ ...snapshot, workingDraft: draft, alternatives: [], ...(share ? { share } : {}) } as CopilotSnapshot, new Date(approvedAt));
  const privateView = viewOf(undefined);
  const names = { holdings: inputs.holdings, accounts: inputs.accounts };
  return strategies.map((r) => {
    const st = r.allocationStrategy!;
    const c = st.citations;
    // #164 (Codex review of c8f860a): the view the decision was added under first, then private. A hash match proves the
    // content is the same, so the second view only removes a false change.
    const facts: FactViews = c?.sharedAs ? [viewOf(c.sharedAs), privateView] : privateView;
    return reasoningOf(r, approved, facts, names);
  });
}

function reasoningOf(r: Recommendation, approved: Recommendation[], facts: FactViews, names: Parameters<typeof subjectName>[1]): RecordReasoning {
  const now = facts instanceof Map ? facts : facts[0];
  // A cited fact by its name in this version; one that changed before approval is said to have changed, never renamed.
  const name = (c: CitedRef, open = false): string => {
    const found = citedFact(c, facts);
    if (found) return subjectName(found.fact, names) ?? found.fact.label;
    const unnamed = unnamedFact(c.ref);
    if (unnamed) return `${unnamed} (changed before this version was approved)`;
    const here = now.get(c.ref);
    if (here) return `${here.label} (changed after Claude cited it)`;
    return open ? "an open item Claude named, no longer open when this version was approved" : "a fact Claude cited, no longer recorded when this version was approved";
  };
  {
    const st = r.allocationStrategy!;
    const c = st.citations;
    const legsOf = (groupId: string) => approved.filter((x) => x.allocationLeg?.groupId === groupId).map((x) => x.title);
    const groups = (c?.groups ?? []).filter((g) => legsOf(g.groupId).length > 0);
    return {
      title: r.title,
      rationale: r.rationale,
      alternative: st.alternative?.summary?.trim() || null,
      cited: !!c,
      basis: (c?.basis ?? []).map((b) => ({ name: name(b), supports: b.supports })),
      groups: groups.map((g) => ({
        actions: legsOf(g.groupId),
        evidence: g.evidence.map((e) => name(e)),
        objective: g.objective ? name(g.objective) : null,
        assumptions: g.assumptions,
        judgement: g.judgement?.trim() || null,
        tradeOffs: g.tradeOffs?.trim() || null,
        unresolved: g.unresolved.map((u) => name(u, true)),
      })),
      notInVersion: (c ? c.groups.map((g) => g.groupId) : st.groupIds).filter((id) => legsOf(id).length === 0).length,
      uncertainties: c?.uncertainties ?? [],
    };
  }
}
