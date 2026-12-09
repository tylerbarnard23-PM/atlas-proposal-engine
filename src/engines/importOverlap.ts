import type { Account, CurrencyCode, CurrencyProblem, Holding, ImportCompleteness, SourceDocument } from "@/domain/types";
import { currencyProblemReason, rowsAgainstTotal } from "./importCompleteness";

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
  /**
   * The review of 95a80e2: why this account can't replace an existing account's holdings (it wasn't read completely),
   * or none. Adding it as a separate account is unaffected: that never touches saved positions.
   */
  replaceBlocked: string[];
  /**
   * #140, for the explanation only: what blocks the update when it's only the cents rule (the rows are within the
   * reader's rounding of a total printed in cents, but not exact), or why its total can't be checked (its currency).
   */
  blockedBy?: { kind: "cents"; stated: number; extracted: number; currency?: CurrencyCode } | { kind: "currency"; problem: CurrencyProblem };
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

const money = (n: number | undefined, currency?: string) =>
  n == null ? "an unknown amount" : `${currency ? `${currency} ` : ""}${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/**
 * The review of 95a80e2: why an incoming account may not replace an existing account's holdings. Only a complete,
 * reconciled account can: its rows add up to its own stated total, and every row was read or resolved. A missing or
 * unreadable row must never erase a saved position.
 */
export function replacementBlockers(
  c: ImportCompleteness | undefined,
  unmatchedNames: string[] = [],
  statedInCents = false,
  currencyProblem?: CurrencyProblem
): string[] {
  // The review of c692215: an account total whose currency couldn't be established can't be checked against its rows.
  if (currencyProblem) {
    const why = `its ${currencyProblemReason(currencyProblem)}, so its rows can't be checked against it`;
    const rows = c && c.unreadableRows > 0 ? [`${c.unreadableRows} row${c.unreadableRows === 1 ? "" : "s"} couldn't be read${unmatchedNames.length ? `: ${unmatchedNames.join(", ")}` : ""}`] : [];
    return [why, ...rows];
  }
  if (!c) return ["it couldn't be checked against a statement total"];
  if (c.status === "complete") {
    // The review of bad7482: a total printed in cents must be matched to the cent before saved holdings are replaced.
    // The reader's rounding tolerance (about USD 3.50 on USD 3.5 million) is enough to hide a missing cash sweep.
    if (!statedInCents || c.stated === undefined || c.extracted === undefined) return [];
    const diffCents = Math.round((c.stated - c.extracted) * 100);
    // #140: the same figures and words as the import review ("USD 2.00 short of the statement total").
    return diffCents === 0 ? [] : [`its rows ${rowsAgainstTotal(c.stated, c.extracted, c.currency, "its")}, and an update must match its statement total to the cent`];
  }
  const out: string[] = [];
  if (c.reason === "total_mismatch") out.push(`its rows add up to ${money(c.extracted, c.currency)} but its statement total is ${money(c.stated, c.currency)}, so a row is missing or misread`);
  if (c.reason === "total_unverified") out.push("values entered during review can't be checked against its statement total");
  if (c.reason === "no_stated_total" || (c.status === "unknown" && !c.reason)) out.push("its statement states no total, so a missing row can't be ruled out");
  if (c.unreadableRows > 0) {
    const names = unmatchedNames.length ? `: ${unmatchedNames.join(", ")}` : "";
    out.push(`${c.unreadableRows} row${c.unreadableRows === 1 ? "" : "s"} couldn't be read${names}`);
  }
  return out.length ? out : ["it wasn't read completely"];
}

/** Each statement account with the existing accounts it may overlap, in the statement's order. */
export function planStatementImport(
  imported: { accounts: Account[]; holdings: Holding[]; accountCompleteness?: Record<string, ImportCompleteness | undefined>; sourceDocument?: SourceDocument },
  current: { accounts: Account[]; holdings: Holding[] }
): StatementAccountPlan[] {
  return imported.accounts.map((incoming, i) => {
    const holdings = imported.holdings.filter((h) => h.accountId === incoming.id);
    const overlaps = current.accounts
      .map((a) => accountOverlap(incoming, holdings, a, current.holdings.filter((h) => h.accountId === a.id)))
      .filter((o): o is AccountOverlap => o != null);
    // Names of this account's rows that couldn't be read and weren't resolved in review (none are imported).
    const extraction = imported.sourceDocument?.extraction;
    const extracted = extraction?.accounts[i];
    const unmatched = (extracted?.holdings ?? []).filter((h) => h.status === "needs_review" && h.marketValue == null).map((h) => h.assetName ?? h.symbol ?? "an unnamed row");
    const c = imported.accountCompleteness?.[incoming.id];
    // The account's own reconciliation (a consolidated statement's), else its document's.
    const rec = extracted?.reconciliation ?? (extraction?.accounts.length === 1 ? extraction.reconciliation : undefined);
    const replaceBlocked = replacementBlockers(c, c && c.unreadableRows > 0 ? unmatched : [], !!rec?.statedInCents, rec?.currencyProblem);
    // #140: the decision above, labelled for its explanation. Only a sole cents blocker is "cents"; a currency problem
    // keeps any unreadable rows listed with it.
    const blockedBy: StatementAccountPlan["blockedBy"] = rec?.currencyProblem
      ? { kind: "currency", problem: rec.currencyProblem }
      : replaceBlocked.length === 1 && c?.status === "complete" && c.stated !== undefined && c.extracted !== undefined
        ? { kind: "cents", stated: c.stated, extracted: c.extracted, currency: c.currency }
        : undefined;
    return { incoming, holdings, overlaps, replaceBlocked, ...(blockedBy ? { blockedBy } : {}) };
  });
}

/** The review of 95a80e2: why a document's accounts can't be imported at all (its rows can't be attributed), or null. */
export function attributionProblem(imported: { sourceDocument?: SourceDocument }): string | null {
  const a = imported.sourceDocument?.extraction?.accountAttribution;
  return a?.status === "unreliable"
    ? `This document appears to hold more than one account, but its rows can't be attributed to them reliably (${a.problem ?? "the accounts aren't each labelled with their own total"}). Nothing was added: supply one account statement at a time.`
    : null;
}

/** Why a set of decisions can't be applied, or null. Every overlapping account needs one; an update must target one of its overlaps, once. */
export function decisionProblem(plan: StatementAccountPlan[], decisions: Record<string, StatementDecision | undefined>): string | null {
  const targets = new Set<string>();
  for (const p of plan) {
    const d = decisions[p.incoming.id];
    if (p.overlaps.length > 0 && !d) {
      const names = p.overlaps.map((o) => o.account.name).join(" or ");
      // #140: when Update isn't available, don't prompt for a choice between it and a second account.
      return p.replaceBlocked.length
        ? `${p.incoming.name} may already be in this household as ${names}, and Update isn't available for this statement. Cancel keeps ${names} as saved.`
        : `${p.incoming.name} may already be in this household as ${names}. Choose whether to update it or add a separate account.`;
    }
    if (d?.kind === "update") {
      if (!p.overlaps.some((o) => o.account.id === d.accountId)) return `${p.incoming.name} can only update an account it overlaps.`;
      if (p.replaceBlocked.length) return `${p.incoming.name} can't replace saved holdings: ${p.replaceBlocked.join("; ")}.`;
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
