import type { Account, ClientProfile, Holding, PresentedClientBrief, Recommendation } from "@/domain/types";
import { isKeepCurrent } from "./keepCurrent";
import { reportingValue } from "./valuationTotals";

// Proposal delivery (docs/roadmap/PROPOSAL_DELIVERY.md): what the client PDF leads with: the client's goal, what
// changes (or that nothing does) and why. It reads only the evaluator's result the document already computed (current
// and proposed holdings) and the approved recommendations; it never calculates a figure of its own.

const EPSILON = 0.005; // half a cent, as the evaluator's own tolerance

export interface StoryGoal {
  /** Where the goal comes from: the presented brief, the earlier profile's free text, or nowhere. */
  source: "brief" | "earlier_profile" | "none";
  objectives: string | null;
  clarification: string | null;
  timeHorizon: string | null;
}

export interface StoryChangeRow {
  holdingId: string;
  /** "holding": an investment or cash line; "owed": a liability, whose before and after are the amount owed (no sign). */
  kind: "holding" | "owed";
  name: string;
  accountName: string;
  /** In the reporting currency; null when the holding isn't valued in it. A new position starts at 0, an exit ends at 0. */
  before: number | null;
  after: number | null;
}

export interface StoryReason {
  id: string;
  title: string;
  /** The client benefit, else the rationale; null when there is neither. */
  why: string | null;
  /** The evaluator applied this action without changing any modeled value (a tax-loss harvest, for one); false when that isn't known. */
  unchangedModel: boolean;
}

export interface ProposalStory {
  goal: StoryGoal;
  /**
   * "change": approved actions change holdings; "keep_current": a reasoned Keep current and nothing changes;
   * "no_modeled_change": approved actions (not Keep current) that leave every modeled value as it is; "none": no
   * approved action at all besides Keep current.
   */
  outcome: "change" | "keep_current" | "no_modeled_change" | "none";
  changes: StoryChangeRow[];
  /** Holdings (not cash, not liabilities) that no approved action changes; a liability is never counted here. */
  unchanged: { count: number };
  /** Approved actions whose text is in the client PDF (`includeInPdf`), in saved order. */
  reasons: StoryReason[];
  /** Approved actions the advisor left out of the client PDF: counted, never named; their effect stays in `changes`. */
  leftOut: number;
  /** The Keep current reasons, for that outcome. */
  keepReasons: string[];
}

/** The client's goal as this document presents it: the brief's own answers, never a guess. */
export function storyGoal(client: ClientProfile, brief: PresentedClientBrief | undefined): StoryGoal {
  if (brief) {
    const obj = brief.answers.find((a) => a.question === "objectives");
    const horizon = brief.answers.find((a) => a.question === "timeHorizon");
    if (obj || horizon) {
      return { source: "brief", objectives: obj?.answer ?? null, clarification: obj?.clarification ?? null, timeHorizon: horizon?.answer ?? null };
    }
    return { source: "none", objectives: null, clarification: null, timeHorizon: null };
  }
  // A version approved before the brief existed: its earlier profile text, labelled as such where it's shown.
  const earlier = client.investmentObjective?.trim();
  return earlier ? { source: "earlier_profile", objectives: earlier, clarification: null, timeHorizon: null } : { source: "none", objectives: null, clarification: null, timeHorizon: null };
}

const isPosition = (h: Holding) => !h.isLiability && h.assetClass !== "liability";
const owed = (v: number | null) => (v == null ? null : Math.abs(v));

/**
 * Whether the evaluator moved a holding. Its resolved reporting value decides when both sides are valued: a locked
 * approved value moves in its own currency while the statement amount moves in proportion, so a zero statement row
 * stays zero after a sale from a positive approved value (proposalEngine). The amounts are the fallback when the
 * holding isn't valued in the reporting currency.
 */
function moved(before: Holding, after: Holding): boolean {
  const a = reportingValue(before);
  const b = reportingValue(after);
  if (a != null && b != null) return Math.abs(b - a) >= EPSILON;
  if ((a == null) !== (b == null)) return true;
  const approved = (h: Holding) => h.proposalApprovedValue?.amount ?? 0;
  return Math.abs(after.nativeMarketValue - before.nativeMarketValue) >= EPSILON || Math.abs(approved(after) - approved(before)) >= EPSILON;
}
const hasValue = (h: Holding) => Math.abs(reportingValue(h) ?? 0) >= EPSILON || Math.abs(h.nativeMarketValue) >= EPSILON || Math.abs(h.proposalApprovedValue?.amount ?? 0) >= EPSILON;

/**
 * The holdings whose value the approved set changes, from the document's own current and proposed holdings (the
 * shared evaluator's result). In the order of the current holdings, then new positions; cash lines included, since a
 * change in cash is a change the client sees. A liability the approved set changes (a debt paydown) follows, as the
 * amount owed before and after; liabilities are never counted as unchanged holdings.
 */
export function storyChanges(current: Holding[], proposed: Holding[], accounts: Account[]): { changes: StoryChangeRow[]; unchanged: number } {
  const accountName = (id: string) => accounts.find((a) => a.id === id)?.name ?? id;
  const after = new Map(proposed.map((h) => [h.id, h] as const));
  const changes: StoryChangeRow[] = [];
  let unchanged = 0;
  for (const h of current.filter(isPosition)) {
    const p = after.get(h.id);
    if (p && !moved(h, p)) {
      if (h.assetClass !== "cash") unchanged += 1;
      continue;
    }
    changes.push({ holdingId: h.id, kind: "holding", name: h.assetName, accountName: accountName(h.accountId), before: reportingValue(h), after: p ? reportingValue(p) : 0 });
  }
  const known = new Set(current.map((h) => h.id));
  for (const p of proposed.filter(isPosition)) {
    if (known.has(p.id) || !hasValue(p)) continue;
    changes.push({ holdingId: p.id, kind: "holding", name: p.assetName, accountName: accountName(p.accountId), before: 0, after: reportingValue(p) });
  }
  for (const h of current.filter((x) => !isPosition(x))) {
    const p = after.get(h.id);
    if (!p || !moved(h, p)) continue;
    changes.push({ holdingId: h.id, kind: "owed", name: h.assetName, accountName: accountName(h.accountId), before: owed(reportingValue(h)), after: owed(reportingValue(p)) });
  }
  return { changes, unchanged };
}

export function proposalStory(input: {
  client: ClientProfile;
  brief: PresentedClientBrief | undefined;
  holdings: Holding[];
  proposedHoldings: Holding[];
  accounts: Account[];
  /** Every advisor-approved recommendation, in saved order. */
  approved: Recommendation[];
  /** The approved proposal is a reasoned Keep current with no change beside it (keepCurrentProblems). */
  noChange: boolean;
  /**
   * The approved recommendations the evaluator's action record shows changing a value (applyWithActionRecord on the
   * same inputs); null when that record isn't available (a version under an earlier evaluator rule).
   */
  modeled: ReadonlySet<string> | null;
}): ProposalStory {
  const goal = storyGoal(input.client, input.brief);
  const { changes, unchanged } = storyChanges(input.holdings, input.proposedHoldings, input.accounts);
  const keep = input.approved.filter(isKeepCurrent);
  const actions = input.approved.filter((r) => !isKeepCurrent(r));
  const why = (r: Recommendation) => r.clientBenefit?.trim() || r.rationale.trim() || null;
  if (input.noChange && keep.length > 0) {
    return { goal, outcome: "keep_current", changes: [], unchanged: { count: unchanged }, reasons: [], leftOut: 0, keepReasons: keep.filter((r) => r.includeInPdf).map((r) => r.rationale.trim()) };
  }
  // An action left out of the client PDF (includeInPdf: false) keeps its effect in the figures, but none of its
  // advisor-written text (title, benefit, rationale) reaches the client's copy.
  const shown = actions.filter((r) => r.includeInPdf);
  return {
    goal,
    outcome: changes.length > 0 ? "change" : actions.length > 0 ? "no_modeled_change" : "none",
    changes,
    unchanged: { count: unchanged },
    reasons: shown.map((r) => ({ id: r.id, title: r.title, why: why(r), unchangedModel: input.modeled != null && !input.modeled.has(r.id) })),
    leftOut: actions.length - shown.length,
    keepReasons: [],
  };
}

/** "from $350,000.00 to $330,000.00": direction in words, since the PDF's font has no arrow glyph. */
export function fromTo(before: number | null, after: number | null, money: (n: number) => string, unvalued: string): string {
  const v = (n: number | null) => (n == null ? unvalued : money(n));
  return `from ${v(before)} to ${v(after)}`;
}
