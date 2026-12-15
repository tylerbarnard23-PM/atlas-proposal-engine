// PR 7 (docs/roadmap/RECOMMENDATION_EXPERIENCE.md): one implementation group read as an advisor's working paper. A
// read-only view over the shared engines (evaluateSelection, evaluateExposure, previewRecommendation, actionTaxFacts
// and the restriction checks): it computes nothing of its own, estimates no gain and invents no figure. Missing
// classifications stay "not available"; a restricted category it can't check says so.
import type { SecurityClassification } from "@/domain/classification";
import type { AssetClass, Recommendation } from "@/domain/types";
import { actionTaxFacts, type MissingTaxFact } from "./actionTaxFacts";
import { EXPLICIT_SALE } from "./allocationDesk";
import { candidateRestriction, deskWith, evaluateSelection, legRestriction, type ProposalInputs } from "./allocationProposal";
import { evaluateExposure, type ExposureBucket, type ExposureResult } from "./exposureEngine";
import { previewRecommendation } from "./recommendationPreview";
import { classificationFor, classificationKey } from "./securityClassification";

export type PaperDimension = "industry" | "geography" | "currency";
const DIMENSIONS: PaperDimension[] = ["industry", "geography", "currency"];
/** A change smaller than this, in percentage points, reads as no change. */
const MOVED_PTS = 0.05;
const EPSILON = 0.005;
const round1 = (n: number) => Math.round(n * 10) / 10 + 0;
const cents = (n: number) => Math.round(n * 100) / 100 + 0;

export interface PaperRestriction {
  kind: "blocked" | "unchecked";
  text: string;
}

export interface GroupPaper {
  /** The group's own effect by asset class: the active alternative without it and with it (percent of the result's scope). */
  mix: { assetClass: AssetClass; label: string; beforePct: number; afterPct: number; deltaPts: number; deltaAmount: number }[];
  /** The buckets the group moves in each dimension, with each side's coverage. A null side holds nothing in that bucket. */
  exposure: {
    dimension: PaperDimension;
    moved: { id: string; label: string; kind: ExposureBucket["kind"]; beforePct: number | null; afterPct: number | null; deltaPts: number }[];
    coverage: { before: number | null; after: number | null };
  }[];
  /** The largest directly held position, without and with the group (never summed with through-fund holdings). */
  largest: { before: { name: string; pct: number | null } | null; after: { name: string; pct: number | null } | null };
  /** Cash lines the group moves, in the reporting currency. */
  cash: { holdingId: string; name: string; accountName: string; before: number; after: number; change: number }[];
  /** Why the group can't be applied as it stands (the evaluator's gate), or none. */
  problems: string[];
  legs: {
    id: string;
    name: string;
    accountName: string;
    change: "reduce" | "increase";
    /** The amount the evaluator moves, or the requested amount when it can't apply the leg. */
    amount: number | null;
    /** Tax facts a sale turns on that aren't recorded; never an estimate. */
    tax: MissingTaxFact[];
    /** A purchase against the client's restrictions, or null (a sale is never blocked by a purchase restriction). */
    restriction: PaperRestriction | null;
  }[];
  /** The worst restriction across the group's purchases. */
  restriction: PaperRestriction["kind"] | null;
}

function largestOf(r: ExposureResult): GroupPaper["largest"]["before"] {
  let best: ExposureResult["concentration"][number] | null = null;
  for (const row of r.concentration) if (row.direct.proposed > EPSILON && (!best || row.direct.proposed > best.direct.proposed)) best = row;
  return best ? { name: best.name, pct: best.direct.proposedPct == null ? null : round1(best.direct.proposedPct) } : null;
}

/** The alternative without these legs: once the advisor adds a group, its legs are saved and members of the draft, so
 * the group's own effect is measured against the alternative with them taken out (Codex review of c8f860a). */
function withoutLegs(inp: ProposalInputs, legs: Recommendation[]): ProposalInputs {
  const ids = new Set(legs.map((l) => l.id));
  if (!inp.recommendations.some((r) => ids.has(r.id)) && !inp.draft.memberIds.some((x) => ids.has(x))) return inp;
  return { ...inp, recommendations: inp.recommendations.filter((r) => !ids.has(r.id)), draft: { ...inp.draft, memberIds: inp.draft.memberIds.filter((x) => !ids.has(x)) } };
}

export function groupPaper(full: ProposalInputs, legs: Recommendation[], ctx: { classifications: SecurityClassification[] }): GroupPaper {
  const inp = withoutLegs(full, legs);
  const before = evaluateSelection(inp, [], null);
  const after = evaluateSelection(inp, legs, null);
  const classes = new Set<AssetClass>([...before.rows, ...after.rows].map((r) => r.assetClass));
  const mix = [...classes].map((c) => {
    const b = before.rows.find((r) => r.assetClass === c);
    const a = after.rows.find((r) => r.assetClass === c);
    const beforePct = b?.resultPct ?? 0;
    const afterPct = a?.resultPct ?? 0;
    return { assetClass: c, label: (a ?? b)!.label, beforePct, afterPct, deltaPts: round1(afterPct - beforePct), deltaAmount: cents((a?.resultAmount ?? 0) - (b?.resultAmount ?? 0)) };
  });

  const deskBefore = deskWith(inp);
  const deskAfter = deskWith(inp, legs);
  const exposureOf = (desk: typeof deskBefore) => evaluateExposure({ desk, holdings: inp.holdings, classifications: ctx.classifications, recommendations: [...inp.recommendations, ...legs] });
  const eb = exposureOf(deskBefore);
  const ea = exposureOf(deskAfter);
  const exposure = DIMENSIONS.map((d) => {
    const bs = new Map(eb.dimensions[d].buckets.map((x) => [x.id, x] as const));
    const as = new Map(ea.dimensions[d].buckets.map((x) => [x.id, x] as const));
    const moved = [...new Set([...bs.keys(), ...as.keys()])]
      .map((id) => {
        const b = bs.get(id);
        const a = as.get(id);
        const beforePct = b?.proposedPct ?? null;
        const afterPct = a?.proposedPct ?? null;
        return { id, label: (a ?? b)!.label, kind: (a ?? b)!.kind, beforePct, afterPct, deltaPts: round1((afterPct ?? 0) - (beforePct ?? 0)) };
      })
      .filter((x) => Math.abs((x.afterPct ?? 0) - (x.beforePct ?? 0)) >= MOVED_PTS)
      .sort((x, y) => Math.abs(y.deltaPts) - Math.abs(x.deltaPts) || x.label.localeCompare(y.label));
    return { dimension: d, moved, coverage: { before: eb.dimensions[d].coverage.proposed, after: ea.dimensions[d].coverage.proposed } };
  });

  const cashBefore = new Map(deskBefore.positions.filter((p) => p.assetClass === "cash").map((p) => [p.id, p] as const));
  const cash: GroupPaper["cash"] = [];
  for (const p of deskAfter.positions) {
    if (p.assetClass !== "cash") continue;
    const b = cashBefore.get(p.id);
    const from = b?.proposed ?? 0;
    const to = p.proposed ?? 0;
    if (b?.proposed === null || p.proposed === null || Math.abs(to - from) < EPSILON) continue;
    cash.push({ holdingId: p.id, name: p.name, accountName: p.accountName, before: cents(from), after: cents(to), change: cents(to - from) });
  }

  const accountName = (id: string | undefined) => inp.accounts.find((a) => a.id === id)?.name ?? "";
  const paperLegs: GroupPaper["legs"] = legs.map((rec) => {
    const holding = inp.holdings.find((h) => h.id === rec.relatedHoldingId);
    const preview = previewRecommendation({ rec, holdings: inp.holdings, recommendations: inp.recommendations, accounts: inp.accounts, fx: inp.fx, sourceDocuments: [] });
    const moved = preview.standalone?.applied ? preview.standalone.position?.change ?? null : null;
    const change: "reduce" | "increase" = moved != null && Math.abs(moved) >= EPSILON ? (moved < 0 ? "reduce" : "increase") : EXPLICIT_SALE.has(rec.type) ? "reduce" : "increase";
    const candidate = rec.destination?.candidate;
    const restriction =
      change !== "increase" ? null : candidate ? candidateRestriction(inp.client, candidate) : holding ? legRestriction(inp.client, holding, classificationFor(ctx.classifications, classificationKey(holding))) : null;
    return {
      id: rec.id,
      name: holding?.assetName ?? rec.destination?.name ?? rec.title,
      accountName: accountName(holding?.accountId ?? rec.destination?.accountId ?? rec.relatedAccountId),
      change,
      amount: moved != null && Math.abs(moved) >= EPSILON ? cents(Math.abs(moved)) : rec.actionAmount ?? null,
      tax: actionTaxFacts(rec, { holdings: inp.holdings, accounts: inp.accounts, preview }),
      restriction,
    };
  });
  const kinds = paperLegs.map((l) => l.restriction?.kind);
  return {
    mix,
    exposure,
    largest: { before: largestOf(eb), after: largestOf(ea) },
    cash,
    problems: after.problems,
    legs: paperLegs,
    restriction: kinds.includes("blocked") ? "blocked" : kinds.includes("unchecked") ? "unchecked" : null,
  };
}
