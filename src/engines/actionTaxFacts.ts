import type { Account, Holding, Recommendation } from "@/domain/types";
import { EXPLICIT_SALE } from "./allocationDesk";
import type { RecommendationPreview } from "./recommendationPreview";
import { costBasisStatus, hasCostBasisQuestion, taxTreatmentStatus } from "./taxFacts";

// Recommendation builder: the tax facts an action that sells a holding turns on, shown beside the action when they're
// missing (docs/roadmap/RECOMMENDATION_TAX_FACTS.md). Read-only and never inferred: an account's type never stands in
// for its tax treatment, and a missing cost basis is never zero. "Unknown" is the advisor's own answer, kept apart from
// "not recorded". Not a readiness gate.

/** Same exposure, different vehicle or lot: the value doesn't move, but the lot is still sold. */
const SWAPS = new Set<Recommendation["type"]>(["tax_loss_harvest", "replace_high_fee_fund", "improve_asset_location"]);
const EPSILON = 0.005;

export interface MissingTaxFact {
  kind: "tax_treatment" | "cost_basis";
  status: "not_recorded" | "unknown";
  accountId: string;
  holdingId?: string;
  /** One sentence: what's missing and where. */
  text: string;
}

/**
 * Whether the action sells some of its linked holding. A same-exposure swap always sells the lot. Otherwise the
 * engine's own standalone result decides whenever it applied the action, so an explicit target that raises the
 * holding or leaves it unchanged isn't a sale whatever the type label says. Only without a result (the action
 * can't be applied yet) does an explicit sale type with an amount, and no target, stand in for the movement.
 */
export function sellsHolding(rec: Recommendation, holding: Holding | undefined, preview: Pick<RecommendationPreview, "standalone"> | null): boolean {
  if (!holding || !hasCostBasisQuestion(holding)) return false;
  if (SWAPS.has(rec.type)) return true;
  const result = preview?.standalone;
  if (result?.applied && result.position) return result.position.change <= -EPSILON;
  // No result yet. An explicit target may point either way, so its direction waits for the engine (the preview's
  // blocker says why it can't be applied); an amount on an explicit sale type is a sale.
  return rec.proposedValue == null && EXPLICIT_SALE.has(rec.type);
}

export function actionTaxFacts(rec: Recommendation, input: { holdings: Holding[]; accounts: Account[]; preview: Pick<RecommendationPreview, "standalone"> | null }): MissingTaxFact[] {
  if (!rec.relatedHoldingId) return [];
  const holding = input.holdings.find((h) => h.id === rec.relatedHoldingId);
  if (!holding || !sellsHolding(rec, holding, input.preview)) return [];
  const account = input.accounts.find((a) => a.id === holding.accountId);
  if (!account) return [];
  const out: MissingTaxFact[] = [];
  const treatment = taxTreatmentStatus(account);
  if (treatment.status !== "recorded") {
    out.push({
      kind: "tax_treatment",
      status: treatment.status,
      accountId: account.id,
      text: treatment.status === "unknown" ? `${account.name}'s tax treatment is recorded as Unknown.` : `${account.name}'s tax treatment isn't recorded.`,
    });
  }
  // A sale inside a tax-deferred or tax-exempt account realizes no taxable gain: its cost basis doesn't matter here.
  const sheltered = treatment.status === "recorded" && (treatment.value === "tax_deferred" || treatment.value === "tax_exempt");
  if (!sheltered) {
    const basis = costBasisStatus(holding);
    if (basis.status !== "recorded") {
      out.push({
        kind: "cost_basis",
        status: basis.status,
        accountId: account.id,
        holdingId: holding.id,
        text: basis.status === "unknown" ? `${holding.assetName}'s cost basis is recorded as Unknown.` : `${holding.assetName}'s cost basis isn't recorded.`,
      });
    }
  }
  return out;
}

/** The line shown beside the action, or null when every fact it turns on is recorded. */
export function describeTaxFacts(facts: MissingTaxFact[]): string | null {
  if (facts.length === 0) return null;
  return `Tax facts this sale turns on: ${facts.map((f) => f.text).join(" ")}`;
}
