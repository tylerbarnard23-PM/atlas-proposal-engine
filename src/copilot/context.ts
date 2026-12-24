import type { Account, ClientProfile, FxConfirmation, FxRate, Holding, Recommendation, SourceDocument, WorkingDraft } from "@/domain/types";
import { contentHash } from "@/engines/snapshotRecord";

// D4: what a Copilot answer is about. The browser sends it with each request
// and the server recomputes it from the workspace it received; accepting a
// draft recomputes it from the live workspace. Any edit to the client profile
// or the inputs the evaluator reads (holdings, rates, actions, the
// alternative's scope, members, targets or model) changes the revision, so a
// stale preview can't be accepted.

export interface AgentContext {
  clientId: string;
  alternativeId: string;
  alternativeName: string;
  /** The alternative's chosen scope; null means every investment account. */
  scopeAccountIds: string[] | null;
  inputRevision: string;
}

/** The workspace fields the revision covers, as the Copilot request carries them (imports already projected with `forReadiness`). */
export interface ContextSource {
  client: ClientProfile;
  accounts: Account[];
  holdings: Holding[];
  recommendations: Recommendation[];
  fxRates: FxRate[];
  fxConfirmation?: FxConfirmation | null;
  sourceDocuments?: SourceDocument[];
  workingDraft: WorkingDraft;
}

/**
 * Codex's review of 46f3750 (finding 1): a candidate's recorded price and where it comes from stay in the browser. An
 * accepted approved-list purchase takes the list entry, price included, as its review, so every record that leaves the
 * browser (the in-app request) keeps only the valuation's currency and date. Nothing on the server reads the price:
 * `candidateGaps` checks that a valuation was recorded. The revision is taken over the same projection, so the browser,
 * the server and an accept agree; a new price still changes it, because recording a review changes its review date.
 * Records without a reviewed candidate are returned as they are, so their revision is unchanged.
 */
export function withoutCandidatePrices(recs: Recommendation[]): Recommendation[] {
  return recs.map((r) => {
    const c = r.destination?.candidate;
    const v = c?.review?.valuation;
    if (!c || !v) return r;
    const valuation = { currency: v.currency, asOf: v.asOf } as typeof v;
    return { ...r, destination: { ...r.destination!, candidate: { ...c, review: { ...c.review!, valuation } } } };
  });
}

/** The input revision: a content hash, so the browser and the server agree on the same contents whatever their key order. */
export function inputRevisionOf(ws: ContextSource): string {
  const d = ws.workingDraft;
  return contentHash({
    // The whole profile: restrictions, risk, liquidity, income and tax needs shape the advice.
    client: ws.client,
    accounts: ws.accounts,
    holdings: ws.holdings,
    recommendations: withoutCandidatePrices(ws.recommendations),
    fxRates: ws.fxRates,
    fxConfirmation: ws.fxConfirmation ?? null,
    sourceDocuments: ws.sourceDocuments ?? [],
    // The alternative as the evaluator reads it; its derived input record and timestamps are left out.
    draft: { id: d.id, scopeAccountIds: d.scopeAccountIds, memberIds: d.memberIds, targets: d.targets, model: d.model ?? null },
  });
}

/** Claude's returned proposal as read with the draft (held in memory only): its record IDs, and each record's trade. */
export interface ReturnedDraft {
  ids: string[];
  trades: Record<string, string>;
}

/**
 * A record's trade as Claude proposed it: what it does, where and how much. Its review (status, approval, inclusion,
 * rejection, the advisor's candidate review), its wording and its timestamps aren't part of it.
 */
const tradeOf = (r: Recommendation) =>
  contentHash({
    type: r.type,
    account: r.relatedAccountId ?? null,
    holding: r.relatedHoldingId ?? null,
    amount: r.actionAmount ?? null,
    unit: r.actionAmountUnit ?? null,
    currency: r.currency,
    destination: r.destination ? { id: r.destination.id, name: r.destination.name, accountId: r.destination.accountId ?? null, currency: r.destination.currency ?? null } : null,
    group: r.linked?.groupId ?? r.allocationLeg?.groupId ?? null,
  });

export const returnedDraftOf = (drafts: readonly Recommendation[]): ReturnedDraft => ({ ids: drafts.map((d) => d.id), trades: Object.fromEntries(drafts.map((d) => [d.id, tradeOf(d)])) });

/**
 * O1, Codex review of #188: whether the workspace differs from the revision Claude answered only by taking up Claude's
 * returned proposal. With Claude's records left out (from the actions and the alternative's members), it is the shared
 * revision; and each of Claude's records still in it holds its trade as returned.
 */
export function takenUpOnly(ws: ContextSource, returned: ReturnedDraft, sharedRevision: string): boolean {
  const ids = new Set(returned.ids);
  const without = { ...ws, recommendations: ws.recommendations.filter((r) => !ids.has(r.id)), workingDraft: { ...ws.workingDraft, memberIds: ws.workingDraft.memberIds.filter((id) => !ids.has(id)) } };
  if (inputRevisionOf(without) !== sharedRevision) return false;
  return ws.recommendations.filter((r) => ids.has(r.id)).every((r) => returned.trades[r.id] === tradeOf(r));
}

export function agentContextOf(ws: ContextSource): AgentContext {
  const d = ws.workingDraft;
  return { clientId: ws.client.id, alternativeId: d.id, alternativeName: d.name, scopeAccountIds: d.scopeAccountIds, inputRevision: inputRevisionOf(ws) };
}

/** Why a context doesn't describe this workspace, or null when it does. */
export function contextMismatch(ref: AgentContext, ws: ContextSource): string | null {
  const now = agentContextOf(ws);
  if (ref.clientId !== now.clientId) return "This answer is about another client.";
  if (ref.alternativeId !== now.alternativeId) return `This answer is about the alternative "${ref.alternativeName}", which is no longer the active one.`;
  if (ref.inputRevision !== now.inputRevision) return "The workspace changed after this answer (client profile, holdings, rates, actions or the alternative's scope or targets). Ask again for a current preview.";
  return null;
}
