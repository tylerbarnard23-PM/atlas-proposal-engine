import type { Account, AssetClass, WorkingDraft } from "@/domain/types";
import { ASSET_CLASS_LABELS } from "@/domain/assetTaxonomy";
import type { NormalizedHolding } from "./normalizationEngine";
import { suggestedEligibleCash, type EligibleCashSuggestion } from "./statementSuggestions";

// Final polish P1 (docs/roadmap/FINAL_POLISH.md): what Proposal preparation shows before Claude is asked, from the
// recorded workspace only. The draft's allocation targets as the desk holds them (shared with Claude as they are), and
// the in-scope accounts whose eligible cash isn't confirmed, with the statement's suggestion where there is one. Nothing
// here is saved or calculated: confirming still goes through setAccountFunding, editing targets through the desk.

export interface PrepareInputs {
  targets: { assetClass: AssetClass; label: string; pct: number }[];
  /** The targets' sum, or null when none is set. */
  targetTotal: number | null;
  /** In-scope accounts with no confirmed eligible cash, in the accounts' order. */
  funding: { accountId: string; name: string; suggestion: EligibleCashSuggestion | null }[];
}

export function prepareInputs(ws: { workingDraft: Pick<WorkingDraft, "targets" | "scopeAccountIds">; accounts: Account[] }, holdings: NormalizedHolding[]): PrepareInputs {
  const order = Object.keys(ASSET_CLASS_LABELS) as AssetClass[];
  const targets = order
    .filter((c) => typeof ws.workingDraft.targets[c] === "number" && Number.isFinite(ws.workingDraft.targets[c]))
    .map((c) => ({ assetClass: c, label: ASSET_CLASS_LABELS[c], pct: ws.workingDraft.targets[c] as number }));
  const scope = ws.workingDraft.scopeAccountIds;
  const inScope = ws.accounts.filter((a) => !a.isLiabilityAccount && (scope == null || scope.includes(a.id)));
  return {
    targets,
    targetTotal: targets.length ? Math.round(targets.reduce((n, t) => n + t.pct, 0) * 100) / 100 : null,
    funding: inScope.filter((a) => !a.funding).map((a) => ({ accountId: a.id, name: a.name, suggestion: suggestedEligibleCash(a, holdings) })),
  };
}
