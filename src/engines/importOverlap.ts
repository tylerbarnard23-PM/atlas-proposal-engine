import type { Account, Holding } from "@/domain/types";

/**
 * Statement-first onboarding: which existing account a statement's account may already be. A hint for the advisor,
 * never a merge: an overlapping account changes only by the advisor's explicit choice (applyStatementImport refuses
 * without one). Different masked account numbers rule an overlap out; otherwise the same number, the same name, or most
 * of the statement's positions already held with the same quantity flag it. Compares records; calculates nothing.
 */
export type OverlapReason = "account_number" | "same_name" | "same_positions";

export interface AccountOverlap {
  account: Account;
  reasons: OverlapReason[];
  /** How many of the statement account's positions the existing account already holds with the same quantity (or value). */
  matchedPositions: number;
  /** The existing account's holdings, which an update would replace. */
  existingHoldings: number;
}

export interface StatementAccountPlan {
  incoming: Account;
  holdings: Holding[];
  overlaps: AccountOverlap[];
}

/** What the advisor chose for one statement account: add it, or update an overlapping account with it. */
export type StatementDecision = { kind: "add" } | { kind: "update"; accountId: string };

const norm = (s: string | undefined) => (s ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

const positionKey = (h: Holding) => {
  const id = h.identifier?.value?.trim();
  return id ? `id:${id.toUpperCase()}` : `name:${norm(h.assetName)}`;
};

const same = (a: number | undefined, b: number | undefined) => a != null && b != null && Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(a));

function samePosition(a: Holding, b: Holding): boolean {
  if (positionKey(a) !== positionKey(b)) return false;
  if (a.quantity != null && b.quantity != null) return same(a.quantity, b.quantity);
  return a.currency === b.currency && same(a.nativeMarketValue, b.nativeMarketValue);
}

export function accountOverlap(incoming: Account, incomingHoldings: Holding[], existing: Account, existingHoldings: Holding[]): AccountOverlap | null {
  if (incoming.accountNumberMasked && existing.accountNumberMasked && incoming.accountNumberMasked !== existing.accountNumberMasked) return null;
  const reasons: OverlapReason[] = [];
  if (incoming.accountNumberMasked && incoming.accountNumberMasked === existing.accountNumberMasked) reasons.push("account_number");
  if (norm(incoming.name) && norm(incoming.name) === norm(existing.name)) reasons.push("same_name");
  const matchedPositions = incomingHoldings.filter((h) => existingHoldings.some((e) => samePosition(h, e))).length;
  const n = incomingHoldings.length;
  if ((matchedPositions >= 2 && matchedPositions / n >= 0.6) || (n === 1 && existingHoldings.length === 1 && matchedPositions === 1)) reasons.push("same_positions");
  return reasons.length ? { account: existing, reasons, matchedPositions, existingHoldings: existingHoldings.length } : null;
}

/** Each statement account with the existing accounts it may overlap, in the statement's order. */
export function planStatementImport(
  imported: { accounts: Account[]; holdings: Holding[] },
  current: { accounts: Account[]; holdings: Holding[] }
): StatementAccountPlan[] {
  return imported.accounts.map((incoming) => {
    const holdings = imported.holdings.filter((h) => h.accountId === incoming.id);
    const overlaps = current.accounts
      .map((a) => accountOverlap(incoming, holdings, a, current.holdings.filter((h) => h.accountId === a.id)))
      .filter((o): o is AccountOverlap => o != null);
    return { incoming, holdings, overlaps };
  });
}

/** Why a set of decisions can't be applied, or null. Every overlapping account needs one; an update must target one of its overlaps, once. */
export function decisionProblem(plan: StatementAccountPlan[], decisions: Record<string, StatementDecision | undefined>): string | null {
  const targets = new Set<string>();
  for (const p of plan) {
    const d = decisions[p.incoming.id];
    if (p.overlaps.length > 0 && !d) return `${p.incoming.name} may already be in this household as ${p.overlaps.map((o) => o.account.name).join(" or ")}. Choose whether to update it or add a separate account.`;
    if (d?.kind === "update") {
      if (!p.overlaps.some((o) => o.account.id === d.accountId)) return `${p.incoming.name} can only update an account it overlaps.`;
      if (targets.has(d.accountId)) return "Two statement accounts can't update the same account.";
      targets.add(d.accountId);
    }
  }
  return null;
}

export const OVERLAP_REASON_LABELS: Record<OverlapReason, string> = {
  account_number: "same account number",
  same_name: "same account name",
  same_positions: "same positions",
};
