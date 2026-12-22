import type { Account, Holding, Recommendation } from "@/domain/types";
import { allocationLegGroups } from "./allocationProposal";

// Final polish P1 (docs/roadmap/FINAL_POLISH.md): Claude's implementation groups as the advisor reviews them on
// Recommendations, one decision each. Membership comes from allocationLegGroups (the one rule the approval and
// restriction checks use); nothing here calculates. The trade records stay the records the store approves and edits.

export interface TradeGroup {
  groupId: string;
  /** The group's trades in the order they were saved. */
  legs: Recommendation[];
  /** The allocation decision that keeps this group, or null when it was removed. */
  strategy: Recommendation | null;
  /** "Reduce A, B; buy more C", from the holdings the trades move. */
  title: string;
  /** The accounts the trades are in, by name. */
  accounts: string[];
}

const isSale = (r: Recommendation) => r.type === "reduce" || r.type === "sell" || r.type === "raise_cash" || r.type === "reduce_concentration";

/** The trade groups among `recs`, in the order their first trade appears. Records in no group are not returned. */
export function tradeGroups(recs: Recommendation[], ctx: { holdings: Pick<Holding, "id" | "assetName" | "accountId">[]; accounts: Pick<Account, "id" | "name">[] }): TradeGroup[] {
  const of = allocationLegGroups(recs);
  const byGroup = new Map<string, Recommendation[]>();
  for (const r of recs) {
    const g = of.get(r.id);
    if (!g) continue;
    byGroup.set(g, [...(byGroup.get(g) ?? []), r]);
  }
  const holding = new Map(ctx.holdings.map((h) => [h.id, h]));
  const account = new Map(ctx.accounts.map((a) => [a.id, a.name]));
  const nameOf = (r: Recommendation) => (r.relatedHoldingId && holding.get(r.relatedHoldingId)?.assetName) || r.destination?.name || r.title || "Untitled";
  const accountOf = (r: Recommendation) => {
    const id = r.relatedAccountId ?? (r.relatedHoldingId ? holding.get(r.relatedHoldingId)?.accountId : undefined) ?? r.destination?.accountId;
    return id ? account.get(id) ?? null : null;
  };
  return [...byGroup].map(([groupId, legs]) => {
    const sells = legs.filter(isSale).map(nameOf);
    const buys = legs.filter((l) => !isSale(l)).map(nameOf);
    const title = [sells.length ? `Reduce ${sells.join(", ")}` : null, buys.length ? `buy more ${buys.join(", ")}` : null].filter(Boolean).join("; ");
    return {
      groupId,
      legs,
      strategy: recs.find((r) => r.allocationStrategy?.groupIds.includes(groupId)) ?? null,
      title: title.charAt(0).toUpperCase() + title.slice(1),
      accounts: [...new Set(legs.map(accountOf).filter((x): x is string => !!x))],
    };
  });
}
