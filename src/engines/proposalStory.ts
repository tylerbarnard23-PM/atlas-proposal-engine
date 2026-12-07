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
  name: string;
  accountName: string;
  /** In the reporting currency; null when the holding isn't valued in it. A new position starts at 0, an exit ends at 0. */
  before: number | null;
  after: number | null;
}

export interface StoryReason {
  id: string;
  title: string;
  /** The client benefit, else the rationale; null when the advisor left the action's prose out of the document. */
  why: string | null;
}

export interface ProposalStory {
  goal: StoryGoal;
  /** "change": approved actions change holdings; "keep_current": a reasoned Keep current and nothing changes; "none": nothing approved changes anything. */
  outcome: "change" | "keep_current" | "none";
  changes: StoryChangeRow[];
  /** Holdings (not cash, not liabilities) that no approved action changes. */
  unchanged: { count: number };
  reasons: StoryReason[];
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

/**
 * The holdings whose value the approved set changes, from the document's own current and proposed holdings (the
 * shared evaluator's result). In the order of the current holdings, then new positions; cash lines included, since a
 * change in cash is a change the client sees.
 */
export function storyChanges(current: Holding[], proposed: Holding[], accounts: Account[]): { changes: StoryChangeRow[]; unchanged: number } {
  const accountName = (id: string) => accounts.find((a) => a.id === id)?.name ?? id;
  const after = new Map(proposed.map((h) => [h.id, h] as const));
  const changes: StoryChangeRow[] = [];
  let unchanged = 0;
  for (const h of current.filter(isPosition)) {
    const p = after.get(h.id);
    const moved = !p || Math.abs(p.nativeMarketValue - h.nativeMarketValue) >= EPSILON;
    if (!moved) {
      if (h.assetClass !== "cash") unchanged += 1;
      continue;
    }
    changes.push({ holdingId: h.id, name: h.assetName, accountName: accountName(h.accountId), before: reportingValue(h), after: p ? reportingValue(p) : 0 });
  }
  const known = new Set(current.map((h) => h.id));
  for (const p of proposed.filter(isPosition)) {
    if (known.has(p.id) || Math.abs(p.nativeMarketValue) < EPSILON) continue;
    changes.push({ holdingId: p.id, name: p.assetName, accountName: accountName(p.accountId), before: 0, after: reportingValue(p) });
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
}): ProposalStory {
  const goal = storyGoal(input.client, input.brief);
  const { changes, unchanged } = storyChanges(input.holdings, input.proposedHoldings, input.accounts);
  const keep = input.approved.filter(isKeepCurrent);
  const actions = input.approved.filter((r) => !isKeepCurrent(r));
  const why = (r: Recommendation) => (r.includeInPdf ? (r.clientBenefit?.trim() || r.rationale.trim() || null) : null);
  if (input.noChange && keep.length > 0) {
    return { goal, outcome: "keep_current", changes: [], unchanged: { count: unchanged }, reasons: [], keepReasons: keep.filter((r) => r.includeInPdf).map((r) => r.rationale.trim()) };
  }
  return {
    goal,
    outcome: changes.length > 0 ? "change" : "none",
    changes,
    unchanged: { count: unchanged },
    reasons: actions.map((r) => ({ id: r.id, title: r.title, why: why(r) })),
    keepReasons: [],
  };
}

/** "from $350,000.00 to $330,000.00": direction in words, since the PDF's font has no arrow glyph. */
export function fromTo(before: number | null, after: number | null, money: (n: number) => string, unvalued: string): string {
  const v = (n: number | null) => (n == null ? unvalued : money(n));
  return `from ${v(before)} to ${v(after)}`;
}
