import type { AccountTaxTreatmentAnswer, CurrencyCode } from "@/domain/types";
import { answerValue, type TIMING_LABEL } from "@/engines/clientDiscovery";
import { costBasisStatus, hasCostBasisQuestion, taxTreatmentStatus } from "@/engines/taxFacts";
import { shareChecks, type ShareCheck } from "@/engines/shareChecks";
import { useAtlasStore } from "@/store/useStore";

// Task 5: a pre-share check resolved in place, through the store actions Client objectives and Accounts & Assets use.
// Nothing here decides what is missing; that stays in shareChecks.

export type FixChoice =
  | { resolution: number }
  | { currency: CurrencyCode }
  | { timing: keyof typeof TIMING_LABEL }
  | { review: true }
  | { taxTreatment: AccountTaxTreatmentAnswer }
  | { costBasisUnknown: true };

/** The taxable accounts' holdings whose cost basis isn't recorded (a brokerage account with no treatment counts as taxable, as in shareChecks). */
export function costBasisMissing(s: ReturnType<typeof useAtlasStore.getState>): string[] {
  const taxable = new Set(
    s.accounts
      .filter((a) => {
        const t = taxTreatmentStatus(a);
        return t.value === "taxable" || (t.status === "not_recorded" && a.type === "brokerage");
      })
      .map((a) => a.id)
  );
  return s.holdings.filter((h) => taxable.has(h.accountId) && hasCostBasisQuestion(h) && costBasisStatus(h).status === "not_recorded").map((h) => h.id);
}

export function applyFix(c: ShareCheck, choice: FixChoice): void {
  const s = useAtlasStore.getState();
  // An answer given here records the advisor's review only when nothing else was waiting for it, so a review never
  // covers an answer the advisor didn't look at here.
  const answer = (apply: () => void) => {
    const othersWaiting = shareChecks(s).some((x) => x.fix.kind === "review");
    apply();
    if (!othersWaiting) useAtlasStore.getState().recordDiscoveryReview();
  };
  const liquidity = answerValue(s.client, "liquidity");
  if ("resolution" in choice) {
    const r = c.resolutions?.[choice.resolution];
    if (r) answer(() => r.answers.forEach(([q, v]) => s.setDiscoveryAnswer(q, v as never)));
  } else if ("currency" in choice && c.fix.kind === "withdrawal_currency" && liquidity) {
    answer(() => s.setDiscoveryAnswer("liquidity", { ...liquidity, currency: choice.currency }));
  } else if ("timing" in choice && c.fix.kind === "withdrawal_timing" && liquidity) {
    answer(() => s.setDiscoveryAnswer("liquidity", { ...liquidity, timing: choice.timing }));
  } else if ("review" in choice && c.fix.kind === "review") {
    s.recordDiscoveryReview();
  } else if ("taxTreatment" in choice && c.fix.kind === "tax_treatment" && c.fix.id) {
    s.recordAccountTaxTreatment(c.fix.id, choice.taxTreatment);
  } else if ("costBasisUnknown" in choice && c.fix.kind === "cost_basis") {
    for (const id of costBasisMissing(s)) s.recordHoldingCostBasis(id, "unknown");
  }
}
