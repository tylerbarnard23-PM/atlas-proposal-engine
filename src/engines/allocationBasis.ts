import type { Account, AllocationStrategy, AssetClass, ClassWeight, ClientProfile, CurrencyCode, FxRate, Holding, MaterialBasis, WorkingDraft } from "@/domain/types";
import { ASSET_CLASS_LABELS } from "@/domain/assetTaxonomy";
import { answerHash, conflictsOf, QUESTIONS, questionStatus } from "./clientDiscovery";
import { contentHash } from "./snapshotRecord";
import { scopeAccountIds } from "./allocationDesk";
import { normalizeHoldings } from "./normalizationEngine";
import { costBasisCents, costBasisStatus, hasCostBasisQuestion, taxTreatmentStatus } from "./taxFacts";

// #119 (review of d004791, findings 4 and 6): what an allocation strategy was
// decided on, whether those facts have changed since, and whether a strategy
// record is internally consistent. Shared by the Copilot tool (creation), the
// store (re-review), readiness (before a new version or final PDF) and the
// backup/version parser (restore), so all of them apply the same rules.

const label = (c: AssetClass) => ASSET_CLASS_LABELS[c] ?? c;
const round1 = (n: number) => Math.round(n * 10) / 10;

/** The facts a material change of which needs the advisor's re-review. */
export interface BasisSource {
  client: ClientProfile;
  accounts: Account[];
  holdings: Holding[];
  fxRates: FxRate[];
  reportingCurrency: CurrencyCode;
}

/** The fingerprint recipe: 2 = the facts the engines consume (re-review finding 4). A basis with another recipe asks for one re-review. */
export const MATERIAL_RECIPE = 2;

const cents = (n: number | null) => (n == null ? null : Math.round(n * 100) / 100);

/**
 * Fingerprints of the facts an allocation strategy was decided on, as the engines consume them (re-review finding 4):
 * - brief: every answer's content hash (value and clarification) and its review status, conflicts, restrictions on file;
 * - holdings: each in-scope holding as valued (normalizeHoldings: the resolved amount and currency, units, the value in
 *   the reporting currency), its class, date, liquidity and restrictions;
 * - fx: the rate each in-scope currency is converted at, with every leg of a cross rate (a GBP holding reported in
 *   EUR through USD changes when GBP/USD does);
 * - funding: the in-scope accounts' funding rule (eligible cash line, reserve and its currency);
 * - scope: the alternative's accounts;
 * - tax (Codex's review of 54743d3, finding 2): the in-scope accounts' tax treatment as the advisor recorded it, and the
 *   in-scope investments' cost basis (recorded amount and currency, Unknown, or not recorded). Review dates aren't part
 *   of it, so confirming the same value again isn't a change. A cost basis is compared in whole cents (the one
 *   precision rule, costBasisCents). A working strategy recorded before it asks for one re-review (LEGACY_TAX); an
 *   approved version's frozen copy without it is judged as approved.
 */
export function materialBasis(src: BasisSource, strategyScope: string[], alternativeScope: string[]): MaterialBasis {
  const inScope = new Set(strategyScope);
  const valued = normalizeHoldings(src.holdings, src.fxRates, src.reportingCurrency).filter((h) => inScope.has(h.accountId) && !h.isLiability && h.assetClass !== "liability");
  const lines = valued
    .map((h) => [h.id, h.accountId, h.assetClass, h.quantity ?? null, h.valuation.status, h.valuation.currency, h.valuation.amount, cents(h.reportingMarketValue), h.valuationDate ?? null, h.liquidity ?? null, h.restrictions?.trim() || null])
    .sort((a, b) => String(a[0]).localeCompare(String(b[0])));
  const rates = [
    ...new Map(
      valued.map((h) => {
        const v = h.valuation;
        const legs = v.status === "valued" ? (v.rateLegs ?? []).map((l) => [l.base, l.quote, l.rate]) : null;
        return [v.currency, [v.currency, v.status === "valued" ? v.rate : null, legs]] as const;
      })
    ).values(),
  ].sort((a, b) => String(a[0]).localeCompare(String(b[0])));
  const funding = src.accounts
    .filter((a) => inScope.has(a.id))
    .map((a) => [a.id, a.funding ? [a.funding.cashHoldingId, a.funding.reserve, a.funding.reserveCurrency ?? null] : null])
    .sort((a, b) => String(a[0]).localeCompare(String(b[0])));
  const c = src.client;
  const brief = {
    answers: QUESTIONS.map(({ id }) => [id, questionStatus(c, id) === "not_discussed" ? null : answerHash(c, id), questionStatus(c, id)]),
    conflicts: conflictsOf(c),
    restrictionsOnFile: [...(c.restrictedSecurities ?? [])].sort(),
    reportingCurrency: src.reportingCurrency,
  };
  const tax = {
    accounts: src.accounts
      .filter((a) => inScope.has(a.id))
      .map((a) => {
        const t = taxTreatmentStatus(a);
        return [a.id, t.status, t.value];
      })
      .sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
    holdings: src.holdings
      .filter((h) => inScope.has(h.accountId) && hasCostBasisQuestion(h))
      .map((h) => {
        const b = costBasisStatus(h);
        return [h.id, b.status, b.amount == null ? null : costBasisCents(b.amount), b.status === "recorded" ? b.currency : null];
      })
      .sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
  };
  return {
    recipe: MATERIAL_RECIPE,
    scope: contentHash([...alternativeScope].sort()),
    brief: contentHash(brief),
    holdings: contentHash({ scope: [...strategyScope].sort(), lines }),
    fx: contentHash({ reporting: src.reportingCurrency, rates }),
    funding: contentHash(funding),
    tax: contentHash(tax),
  };
}

/** The alternative a strategy belongs to: the draft that has it as a member, else the first one (the active alternative). */
export function strategyAlternative(recId: string, drafts: WorkingDraft[]): WorkingDraft | undefined {
  return drafts.find((d) => d.memberIds.includes(recId)) ?? drafts[0];
}

const PART_LABEL: Record<Exclude<keyof MaterialBasis, "recipe">, string> = {
  scope: "the alternative's accounts (scope)",
  brief: "the client brief",
  holdings: "the holdings or values in its scope",
  fx: "the exchange rates",
  funding: "the funding rules (eligible cash or reserve) in its scope",
  tax: "the tax facts in its scope (an account's tax treatment or a holding's cost basis)",
};

/** Why a working strategy recorded before the tax facts were part of its basis asks for one re-review. */
export const LEGACY_TAX = "its basis was recorded before the tax facts in its scope were checked (re-review once to record them)";

/**
 * What changed since the strategy was decided (or last re-reviewed by the advisor), in words; empty when nothing material did.
 * A record from before this check (no recorded basis) needs one re-review.
 */
export function strategyChanges(s: AllocationStrategy, src: BasisSource, alternativeScope: string[], opts: { frozen?: boolean } = {}): string[] {
  const last = s.reviews?.length ? s.reviews[s.reviews.length - 1] : null;
  const recorded = last?.material ?? s.basis.material;
  const current = !!recorded && recorded.recipe === MATERIAL_RECIPE && !!s.basis.scopeAccountIds;
  // A frozen version: its approval was the review of a strategy whose basis predates this check (re-review finding 6),
  // so a version approved then still issues under the same conditions. A live workspace asks for one re-review.
  if (!current) return opts.frozen ? [] : [recorded ? "its basis was recorded by an earlier check" : "its basis wasn't recorded (prepared before this check)"];
  const now = materialBasis(src, s.basis.scopeAccountIds!, alternativeScope);
  const changed = (Object.keys(PART_LABEL) as (keyof typeof PART_LABEL)[])
    .filter((k) => !(k === "tax" && recorded!.tax === undefined))
    .filter((k) => recorded![k] !== now[k])
    .map((k) => PART_LABEL[k]);
  // A basis recorded before the tax facts were part of it has no tax baseline to compare (finding 2 on ef52acc). A
  // working strategy asks for one re-review, which records the current basis, tax facts included; an approved
  // version's frozen copy is judged as approved, so its issuance and reprints are unchanged.
  if (recorded!.tax === undefined && !opts.frozen) changed.push(LEGACY_TAX);
  return changed;
}

/** Approved strategies whose facts changed, for readiness. */
export function strategiesNeedingReview(ws: BasisSource & { recommendations: { id: string; title: string; approvedByAdvisor: boolean; allocationStrategy?: AllocationStrategy }[]; drafts: WorkingDraft[] }, opts: { frozen?: boolean } = {}) {
  return ws.recommendations
    .filter((r) => r.approvedByAdvisor && r.allocationStrategy)
    .map((r) => {
      const alt = strategyAlternative(r.id, ws.drafts);
      const altScope = alt ? scopeAccountIds(ws.accounts, alt) : ws.accounts.filter((a) => !a.isLiabilityAccount).map((a) => a.id);
      return { id: r.id, title: r.title, changes: strategyChanges(r.allocationStrategy!, ws, altScope, opts) };
    })
    .filter((x) => x.changes.length > 0);
}

// ---------------------------------------------------------------------------
// Weights and record validation (creation and restore)
// ---------------------------------------------------------------------------

/**
 * Why a set of proposed weights can't be used, or an empty list. Percentages of
 * the same in-scope portfolio: one per allowed class, 0–100, totalling 100
 * (cash included, within `tolerance`), and every class held must be listed, even
 * at 0, so nothing (an unclassified holding included) is silently dropped.
 */
export function weightProblems(weights: ClassWeight[], held: AssetClass[], tolerance = 0.1): string[] {
  const out: string[] = [];
  const seen = new Set<AssetClass>();
  for (const w of weights) {
    if (!(w.assetClass in ASSET_CLASS_LABELS) || w.assetClass === "liability") out.push(`${w.assetClass} isn't an investment asset class.`);
    if (seen.has(w.assetClass)) out.push(`${label(w.assetClass)} is listed twice.`);
    seen.add(w.assetClass);
    if (!Number.isFinite(w.pct) || w.pct < 0 || w.pct > 100) out.push(`${label(w.assetClass)}: ${w.pct} isn't a percentage between 0 and 100.`);
  }
  const total = weights.reduce((a, w) => a + (Number.isFinite(w.pct) ? w.pct : 0), 0);
  if (Math.abs(total - 100) > tolerance + 1e-9) out.push(`The weights total ${round1(total)}%, not 100% (cash included).`);
  const missing = held.filter((c) => !seen.has(c));
  if (missing.length) out.push(`Every class held in scope needs a weight (0 to exit it): missing ${missing.map(label).join(", ")}.`);
  return out;
}

/** A weight in a message: two decimals at most, enough to show a difference above 0.05 points. */
const shown = (n: number) => Number(n.toFixed(2));

/**
 * Why a strategy record is inconsistent, or an empty list (finding 6). The
 * weights when proposed may carry the earlier one-decimal display rounding
 * (each class within 0.05), so their total is allowed that much per class.
 */
export function strategyRecordProblems(s: Pick<AllocationStrategy, "outcome" | "proposedWeights" | "currentWeights" | "alternative"> & Partial<Pick<AllocationStrategy, "groupIds" | "citations">> & { basis?: Pick<AllocationStrategy["basis"], "material"> }): string[] {
  const held = s.currentWeights.filter((w) => w.pct > 0.005).map((w) => w.assetClass);
  // Re-review finding 6: a record saved before the material basis (as at d004791) stored one-decimal weights, so an
  // equal-thirds hold reads 33.3/33.3/33.3; each class may carry 0.05 of rounding. A modern record stores exact
  // weights when proposed, and a model's weights total 100 within 0.1.
  const legacy = !s.basis?.material;
  const rounding = 0.05 * Math.max(1, s.currentWeights.length) + 0.01;
  const out = [
    ...weightProblems(s.currentWeights, [], legacy ? rounding : 0.01).map((p) => `When proposed: ${p}`),
    ...weightProblems(s.proposedWeights, held, legacy ? Math.max(0.1, rounding) : 0.1).map((p) => `Proposed: ${p}`),
  ];
  if (s.outcome === "maintain") {
    const differs = new Set([...s.proposedWeights, ...s.currentWeights].map((w) => w.assetClass));
    for (const c of differs) {
      const p = s.proposedWeights.find((w) => w.assetClass === c)?.pct ?? 0;
      const k = s.currentWeights.find((w) => w.assetClass === c)?.pct ?? 0;
      if (Math.abs(p - k) > 0.051) out.push(`A hold keeps the mix, but its ${label(c)} weight (${shown(p)}%) differs from the ${shown(k)}% when proposed.`);
    }
  }
  if (s.alternative?.weights) out.push(...weightProblems(s.alternative.weights, held).map((p) => `Alternative: ${p}`));
  // PR 5c (R21): citations are kept for the groups the strategy keeps, once each.
  if (s.citations) {
    const kept = new Set(s.groupIds ?? []);
    const seen = new Set<string>();
    for (const g of s.citations.groups) {
      if (!kept.has(g.groupId)) out.push(`Its citations name a group the strategy doesn't keep (${g.groupId}).`);
      else if (seen.has(g.groupId)) out.push(`Its citations name a group twice (${g.groupId}).`);
      seen.add(g.groupId);
    }
  }
  return out;
}
