import type { Account, AdvisorProfile, ClientProfile, ComplianceCheck, Holding, Recommendation, WorkingDraft, ClassWeight } from "@/domain/types";
import { DISCLOSURE_LIBRARY } from "@/domain/disclosureLibrary";
import { normalizeHoldings } from "@/engines/normalizationEngine";
import { evaluateWorkspaceReadiness } from "@/engines/complianceEngine";
import { materialBasis } from "@/engines/allocationBasis";
import { scopeAccountIds } from "@/engines/allocationDesk";
import { briefReadiness, deskWith, evaluateSelection, groupLegs, legIdOf, legProblem, checkGroup, type GroupInput, type ProposalInputs, type SelectionResult } from "@/engines/allocationProposal";
import { answerValue, conflictsOf, describeAnswer, missingDetailsOf, QUESTIONS, recordReview, questionStatus } from "@/engines/clientDiscovery";
import { costBasisStatus, hasCostBasisQuestion, taxTreatmentStatus } from "@/engines/taxFacts";
import { contentHash } from "@/engines/snapshotRecord";
import { CopilotContext, executeTool, MAX_DRAFTS_PER_RUN } from "@/copilot/tools";
import type { DeskResult } from "@/engines/allocationDesk";

// Redesign prototype: the one place the prototype reaches the shared engines. Every figure, readiness check and
// allocation decision it shows comes from the production engines and tools through here; the prototype adds no
// calculation of its own. Its only departure is the proposed trade-line limit (proposedDecision below), labelled.

export interface ProtoWorkspace {
  client: ClientProfile;
  advisor: AdvisorProfile;
  accounts: Account[];
  holdings: Holding[];
  recommendations: Recommendation[];
  draft: WorkingDraft;
}

const fxOf = (ws: ProtoWorkspace) => ({ reportingCurrency: ws.client.proposalOutputCurrency || "USD", rates: [] });

export function proposalInputs(ws: ProtoWorkspace): ProposalInputs {
  const fx = fxOf(ws);
  return { holdings: normalizeHoldings(ws.holdings, fx.rates, fx.reportingCurrency), accounts: ws.accounts, recommendations: ws.recommendations, draft: ws.draft, fx, client: ws.client };
}

/** The scope through the shared evaluator: current, and after the given extra (unsaved) legs. */
export function deskOf(ws: ProtoWorkspace, extra: Recommendation[] = []): DeskResult {
  return deskWith(proposalInputs(ws), extra);
}

/** Current, Claude's proposed and the engine's result mix for the selected legs. */
export function mixOf(ws: ProtoWorkspace, legs: Recommendation[], proposed: ClassWeight[] | null): SelectionResult {
  return evaluateSelection(proposalInputs(ws), legs, proposed);
}

// ---------------------------------------------------------------------------
// Unified readiness, grouped by the advisor's task
// ---------------------------------------------------------------------------

export type ReadinessTask = "client" | "portfolio" | "proposal" | "firm";
const TASK_OF: Record<string, ReadinessTask> = {
  client_profile: "client",
  advisor_profile: "firm",
  disclosures_included: "firm",
  accounts_present: "portfolio",
  holdings_present: "portfolio",
  holdings_valued: "portfolio",
  imports_complete: "portfolio",
  unverified_holdings: "portfolio",
  stale_valuations: "portfolio",
  market_data: "portfolio",
  output_currency: "portfolio",
  fx_current: "portfolio",
  fx_available: "portfolio",
};

export interface ReadinessItem extends ComplianceCheck {
  task: ReadinessTask;
}

export function readinessOf(ws: ProtoWorkspace, now: Date): { items: ReadinessItem[]; open: ReadinessItem[]; ready: boolean } {
  const checks = evaluateWorkspaceReadiness({
    client: ws.client,
    advisor: ws.advisor,
    accounts: ws.accounts,
    holdings: ws.holdings,
    recommendations: ws.recommendations,
    disclosures: DISCLOSURE_LIBRARY,
    fxRates: [],
    sourceDocuments: [],
    drafts: [ws.draft],
    now,
  });
  const items = checks.map((c) => ({ ...c, task: TASK_OF[c.code] ?? "proposal" }));
  const open = items.filter((c) => !c.passed);
  return { items, open, ready: open.length === 0 };
}

// ---------------------------------------------------------------------------
// Finding B: the completeness check before anything is shared
// ---------------------------------------------------------------------------

export type CheckLevel = "required" | "unknown_ok" | "optional";
export interface ShareCheck {
  id: string;
  level: CheckLevel;
  title: string;
  /** What to do, in a few words. */
  action: string;
  /** Where it is resolved inline. */
  fix: { kind: "withdrawal_currency" | "withdrawal_timing" | "withdrawal_amount" | "tax_treatment" | "cost_basis" | "discrepancy" | "discovery" | "retain_conflict"; id?: string };
}

export function shareChecks(ws: ProtoWorkspace, opts: { discrepancyOpen: boolean }): ShareCheck[] {
  const out: ShareCheck[] = [];
  // Sharing records the advisor's review, so a not-yet-reviewed answer is not a gap here; only what is missing is.
  const reviewed = recordReview(ws.client, new Date().toISOString());
  const brief = briefReadiness(reviewed);
  const liquidity = answerValue(ws.client, "liquidity");
  if (opts.discrepancyOpen)
    out.push({ id: "discrepancy", level: "required", title: "Rollover IRA total differs from its holdings by $2,520", action: "Decide how to treat it", fix: { kind: "discrepancy" } });
  for (const d of missingDetailsOf(ws.client)) {
    if (d.startsWith("Planned withdrawal: currency"))
      out.push({ id: "w_ccy", level: "required", title: `Withdrawal of ${(liquidity?.amount ?? 0).toLocaleString("en-US")} has no currency`, action: "Choose the currency", fix: { kind: "withdrawal_currency" } });
    else if (d.startsWith("Planned withdrawal: timing")) out.push({ id: "w_time", level: "required", title: "Withdrawal timing not recorded", action: "Choose when it is needed", fix: { kind: "withdrawal_timing" } });
    else if (d.startsWith("Planned withdrawal: amount")) out.push({ id: "w_amt", level: "required", title: "Withdrawal amount not recorded", action: "Enter the amount", fix: { kind: "withdrawal_amount" } });
  }
  const retain = retainConflict(ws);
  for (const issue of brief.issues) {
    if (issue.startsWith("Missing detail")) continue;
    if (retain && issue === `Possible conflict: ${retain.engineText}`) {
      out.push({ id: "retain_conflict", level: "required", title: retain.plain, action: "Choose one", fix: { kind: "retain_conflict" } });
      continue;
    }
    out.push({ id: `brief_${out.length}`, level: "required", title: issue.replace(/\.$/, ""), action: "Answer in discovery", fix: { kind: "discovery" } });
  }
  for (const a of ws.accounts) {
    if (taxTreatmentStatus(a).status === "not_recorded")
      out.push({ id: `tax_${a.id}`, level: "unknown_ok", title: `${a.name}: tax treatment not confirmed`, action: "Confirm or record unknown", fix: { kind: "tax_treatment", id: a.id } });
  }
  const taxable = new Set(ws.accounts.filter((a) => taxTreatmentStatus(a).value === "taxable" || a.type === "brokerage").map((a) => a.id));
  const missingBasis = ws.holdings.filter((h) => taxable.has(h.accountId) && hasCostBasisQuestion(h) && costBasisStatus(h).status === "not_recorded");
  if (missingBasis.length)
    out.push({ id: "basis", level: "unknown_ok", title: `Cost basis missing on ${missingBasis.length} taxable holding${missingBasis.length === 1 ? "" : "s"}`, action: "Enter or record unknown", fix: { kind: "cost_basis" } });
  for (const q of ["securitiesToRetain", "restrictedInvestments"] as const) {
    if (questionStatus(ws.client, q) === "not_discussed")
      out.push({ id: `opt_${q}`, level: "optional", title: `${q === "securitiesToRetain" ? "Positions to keep" : "Investments to avoid"}: not discussed`, action: "Optional", fix: { kind: "discovery", id: q } });
  }
  return out;
}

/**
 * The engine's "reduce concentration but retain" conflict (clientDiscovery.conflictsOf), explained in plain English with
 * the engine's own valuation of the retained positions. Null when the brief has no such conflict.
 */
export function retainConflict(ws: ProtoWorkspace): { engineText: string; plain: string; names: string[]; share: number | null } | null {
  const engineText = conflictsOf(ws.client).find((c) => c.startsWith("Reducing concentration is a priority, but the client wants to retain"));
  if (!engineText) return null;
  const retained = answerValue(ws.client, "securitiesToRetain")?.securities ?? [];
  const assets = proposalInputs(ws).holdings.filter((h) => !h.isLiability);
  // The share is shown only when every position has a reporting value; an unvalued one makes it unavailable, never zero.
  const values = assets.map((h) => h.reportingMarketValue);
  const allValued = values.every((v): v is number => v != null);
  const sum = (hs: typeof assets) => hs.reduce((n, h) => n + (h.reportingMarketValue as number), 0);
  const total = allValued ? sum(assets) : 0;
  const share = allValued && total > 0 ? Math.round((sum(assets.filter((h) => retained.includes(h.assetName))) / total) * 100) : null;
  const names = retained.map(shortName);
  const list = names.length <= 1 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
  const plain = `Reducing concentration is one of the goals, but the clients want to keep ${list}${share != null && share > 0 ? `, ${share}% of their investments` : ""}.`;
  return { engineText, plain, names, share };
}

/** "Apple Inc." reads as "Apple" in sentences. */
export const shortName = (name: string) => name.replace(/,?\s+(Inc\.?|Corporation|Corp\.?|plc|Ltd\.?)$/i, "");

// ---------------------------------------------------------------------------
// Versions and staleness (production: approvedSnapshot, strategiesNeedingReview, reviewAllocationStrategy)
// ---------------------------------------------------------------------------

/**
 * What an approved version freezes, as a fingerprint: the brief's answers as the advisor reads them, the holdings and
 * tax facts, and the approved records. A version is current only while this is unchanged.
 */
export function deliveryKey(ws: ProtoWorkspace): string {
  return contentHash({
    brief: QUESTIONS.map((q) => [q.id, describeAnswer(ws.client, q.id) ?? null]),
    holdings: ws.holdings.map((h) => [h.id, h.nativeMarketValue, h.costBasis ?? null, !!h.costBasisUnknown, h.advisorVerification ?? null]),
    tax: ws.accounts.map((a) => [a.id, a.taxTreatment?.value ?? null]),
    approved: ws.recommendations.filter((r) => r.approvedByAdvisor).map((r) => [r.id, r.actionAmount ?? null, r.allocationStrategy?.reviews?.length ?? 0]),
  });
}

/** The brief as the advisor reads it, question by question (to say what changed since an approval). */
export const briefText = (ws: ProtoWorkspace): Record<string, string | null> => Object.fromEntries(QUESTIONS.map((q) => [q.id, describeAnswer(ws.client, q.id) ?? null]));

/** The approved allocation strategies whose facts changed since they were decided, from the shared readiness check. */
export function staleChanges(ws: ProtoWorkspace, now: Date): string | null {
  return readinessOf(ws, now).open.find((c) => c.code === "allocation_current")?.detail ?? null;
}

/**
 * The advisor's re-review of an approved strategy against the current facts, recorded as production's
 * reviewAllocationStrategy records it: a note and the material basis it was reviewed against.
 */
export function reReviewStrategy(ws: ProtoWorkspace, note: string, now: Date): ProtoWorkspace {
  const text = note.trim();
  if (!text) throw new Error("A re-review needs a note saying what was reviewed.");
  const alternativeScope = scopeAccountIds(ws.accounts, ws.draft);
  return {
    ...ws,
    recommendations: ws.recommendations.map((r) => {
      const st = r.allocationStrategy;
      if (!r.approvedByAdvisor || !st) return r;
      const material = materialBasis({ client: ws.client, accounts: ws.accounts, holdings: ws.holdings, fxRates: [], reportingCurrency: ws.client.proposalOutputCurrency || "USD" }, st.basis.scopeAccountIds ?? alternativeScope, alternativeScope);
      return { ...r, allocationStrategy: { ...st, reviews: [...(st.reviews ?? []), { at: now.toISOString(), note: text, alternativeScope, material }] } };
    }),
  };
}

/**
 * A revised proposal replaces the current one: the earlier approval is withdrawn from the working proposal (an approved
 * version keeps its own frozen copy), so nothing earlier reads as approved for the changed facts.
 */
export function supersede(ws: ProtoWorkspace, now: Date): ProtoWorkspace {
  const old = new Set(ws.recommendations.filter((r) => r.approvedByAdvisor && (r.allocationStrategy || r.allocationLeg)).map((r) => r.id));
  if (!old.size) return ws;
  const at = now.toISOString();
  return {
    ...ws,
    recommendations: ws.recommendations.filter((r) => !old.has(r.id)),
    draft: { ...ws.draft, memberIds: ws.draft.memberIds.filter((id) => !old.has(id)), updatedAt: at },
  };
}

// ---------------------------------------------------------------------------
// Simulated Claude, through the production tools
// ---------------------------------------------------------------------------

export interface SimLeg { holdingId: string; change: "reduce" | "increase"; amount: number }
export interface SimGroup { title: string; rationale: string; legs: SimLeg[] }
export interface SimDecision {
  outcome: "propose_changes" | "maintain_current_mix" | "ask_question";
  headline: string;
  rationale: string;
  question?: { text: string; decides: string };
  proposed_weights?: { asset_class: string; pct: number }[];
  alternative?: { summary: string };
  client_basis?: { question: string; supports: string }[];
  groups?: SimGroup[];
}

export interface ToolTraceEntry { tool: string; ok: boolean; note: string }
export interface DecisionRun {
  ok: boolean;
  error: string | null;
  trace: ToolTraceEntry[];
  /** The records the decision saved as unapproved previews (strategy first, then each feasible group's legs). */
  drafts: Recommendation[];
  /** Each group as returned, with its legs' ids and any reason it isn't feasible. */
  groups: { id: string; title: string; rationale: string; legIds: string[]; problem: string | null }[];
  question: { text: string; decides: string } | null;
}

export type LimitMode = "today" | "proposed";
/** The proposed decision size: implementation groups, legs per group, legs in total (see the design doc). */
export const PROPOSED_LIMITS = { groups: 8, legsPerGroup: 4, legs: 24 } as const;

const toWire = (g: SimGroup) => ({ title: g.title, rationale: g.rationale, legs: g.legs.map((l) => ({ holding_id: l.holdingId, change: l.change, amount: l.amount })) });

/**
 * Runs one decision through the production tool layer, as Claude's connector session does: the two reads on one turn,
 * the decision on the next. With the proposed limit, the groups are prepared with the same engine calls the tool makes
 * (legProblem, groupLegs, checkGroup), under the group-based limit instead of the five-record one.
 */
export function runDecision(ws: ProtoWorkspace, decision: SimDecision, mode: LimitMode, now: Date): DecisionRun {
  const ctx = new CopilotContext({ client: ws.client, advisor: ws.advisor, accounts: ws.accounts, holdings: ws.holdings, fxRates: [], recommendations: ws.recommendations, disclosures: DISCLOSURE_LIBRARY, sourceDocuments: [], workingDraft: ws.draft, alternatives: [] }, now);
  ctx.task = "allocation_proposal";
  const trace: ToolTraceEntry[] = [];
  ctx.turn = 1;
  for (const t of ["get_portfolio_overview", "get_scope_overview"]) {
    const r = executeTool(ctx, t, {});
    trace.push({ tool: t, ok: !r.isError, note: r.isError ? r.content : "Read" });
  }
  ctx.turn = 2;
  const splitGroups = mode === "proposed" && decision.outcome === "propose_changes" && (decision.groups?.length ?? 0) > 0;
  const wire = { ...decision, groups: splitGroups ? undefined : decision.groups?.map(toWire) };
  const r = executeTool(ctx, "propose_allocation", wire);
  trace.push({ tool: "propose_allocation", ok: !r.isError, note: r.isError ? r.content : "Accepted" });
  if (r.isError) return { ok: false, error: r.content, trace, drafts: [], groups: [], question: null };
  const alloc = ctx.allocation!;
  if (!splitGroups) {
    return { ok: true, error: null, trace, drafts: [...ctx.drafts], groups: alloc.groups.map((g) => ({ id: g.id, title: g.title, rationale: g.rationale, legIds: g.legIds, problem: g.problem })), question: alloc.question };
  }
  // The proposed limit: refused whole when over it, never trimmed.
  const groups = decision.groups!;
  const legTotal = groups.reduce((n, g) => n + g.legs.length, 0);
  if (groups.length > PROPOSED_LIMITS.groups || groups.some((g) => g.legs.length > PROPOSED_LIMITS.legsPerGroup) || legTotal > PROPOSED_LIMITS.legs) {
    const msg = `A decision can carry at most ${PROPOSED_LIMITS.groups} groups of up to ${PROPOSED_LIMITS.legsPerGroup} legs (${PROPOSED_LIMITS.legs} legs in all).`;
    trace[trace.length - 1] = { tool: "propose_allocation", ok: false, note: msg };
    return { ok: false, error: msg, trace, drafts: [], groups: [], question: null };
  }
  const inp = ctx.proposalInputs;
  const desk = deskWith(inp);
  const nowIso = now.toISOString();
  const revision = ctx.context.inputRevision;
  const prepared = groups.map((g, gi) => {
    const group: GroupInput = { title: g.title, rationale: g.rationale, legs: g.legs };
    const gid = `grp_ai_${contentHash({ revision, gi, group })}`;
    const first = group.legs.map((l) => legProblem(inp, desk, l)).find((p) => p != null) ?? null;
    const legs = first ? null : groupLegs(inp, group, { group: gid, leg: (i) => legIdOf(gid, i) }, nowIso);
    const { problem } = checkGroup(inp, desk, group, legs);
    return { gid, group, legs: problem ? null : legs, problem };
  });
  const strategy = ctx.drafts[0];
  const note = strategy.complianceNote;
  const legs = prepared.flatMap((g) => g.legs ?? []).map((l) => ({ ...l, complianceNote: note, status: "needs_review" as const, approvedByAdvisor: false, includeInPdf: false }));
  const withGroups: Recommendation = { ...strategy, allocationStrategy: { ...strategy.allocationStrategy!, groupIds: prepared.filter((g) => g.legs).map((g) => g.gid) } };
  return {
    ok: true,
    error: null,
    trace,
    drafts: [withGroups, ...legs],
    groups: prepared.map((g) => ({ id: g.gid, title: g.group.title, rationale: g.group.rationale, legIds: (g.legs ?? []).map((l) => l.id), problem: g.problem })),
    question: null,
  };
}

export const TODAY_RECORD_LIMIT = MAX_DRAFTS_PER_RUN;

// ---------------------------------------------------------------------------
// The advisor's edits and approval
// ---------------------------------------------------------------------------

export interface GroupDef { id: string; title: string; rationale: string; legs: SimLeg[]; legIds: string[]; problem: string | null; legRecs: Recommendation[] }

/** A group after the advisor changes a leg: rebuilt with the same engine calls, keeping its leg ids. */
export function rebuildGroup(ws: ProtoWorkspace, g: Pick<GroupDef, "id" | "title" | "rationale" | "legs">, note: string | undefined, now: Date): GroupDef {
  const inp = proposalInputs(ws);
  const desk = deskWith(inp);
  const group: GroupInput = { title: g.title, rationale: g.rationale, legs: g.legs };
  const first = group.legs.map((l) => legProblem(inp, desk, l)).find((p) => p != null) ?? null;
  const legs = first ? null : groupLegs(inp, group, { group: g.id, leg: (i) => legIdOf(g.id, i) }, now.toISOString());
  const { problem } = checkGroup(inp, desk, group, legs);
  const legRecs = (legs ?? []).map((l) => ({ ...l, complianceNote: note, status: "needs_review" as const, approvedByAdvisor: false, includeInPdf: false }));
  return { ...g, legIds: legRecs.map((l) => l.id), problem, legRecs };
}

/** The advisor approves the strategy and the groups they include: the records join the proposal, approved and in the PDF. */
export function approveProposal(ws: ProtoWorkspace, strategy: Recommendation, groups: GroupDef[], now: Date): ProtoWorkspace {
  const at = now.toISOString();
  const approved = (r: Recommendation): Recommendation => ({ ...r, approvedByAdvisor: true, status: "approved", includeInPdf: true, updatedAt: at });
  const included = groups.filter((g) => !g.problem);
  const recs = [approved({ ...strategy, allocationStrategy: { ...strategy.allocationStrategy!, groupIds: included.map((g) => g.id) } }), ...included.flatMap((g) => g.legRecs.map(approved))];
  const ids = new Set(recs.map((r) => r.id));
  return {
    ...ws,
    recommendations: [...ws.recommendations.filter((r) => !ids.has(r.id)), ...recs],
    draft: { ...ws.draft, memberIds: [...ws.draft.memberIds.filter((id) => !ids.has(id)), ...recs.map((r) => r.id)], updatedAt: at },
  };
}
