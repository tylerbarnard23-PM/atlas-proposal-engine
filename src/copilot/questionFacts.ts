import type { Account, Holding } from "@/domain/types";
import { hasCostBasisQuestion } from "@/engines/taxFacts";

// Advisor UX phase 1 (finding 1 of the 4 December 2026 review): Claude's clarifying question, answered where it is
// shown. This reads which of the facts Stratovell records the question asks about, and which accounts and holdings it
// is about, so the answer card can show the facts on file beside them and take the missing answers. It decides nothing
// and records nothing: the advisor answers, and the answer is saved to the account or holding itself.

export type QuestionFactKind = "account_tax_treatment" | "cost_basis";

const TAX_TREATMENT = /\b(taxable|non-?taxable|tax[- ]deferred|tax[- ]exempt|tax[- ]free|tax[- ]advantaged|tax treatment|tax status|tax[- ]sheltered|IRA|Roth|401\(?k\)?|403\(?b\)?|retirement account|pension)\b/i;
const COST_BASIS = /\b(cost[- ]basis|tax basis|book cost|unreali[sz]ed (?:gains?|loss(?:es)?)|embedded (?:gains?|loss(?:es)?)|capital gains?|purchase (?:price|cost)s?)\b/i;

/** The recorded facts a question asks about, in a fixed order; none when it asks about something else. */
export function questionFactKinds(text: string): QuestionFactKind[] {
  const out: QuestionFactKind[] = [];
  if (TAX_TREATMENT.test(text)) out.push("account_tax_treatment");
  if (COST_BASIS.test(text)) out.push("cost_basis");
  return out;
}

/** The accounts and holdings a question names, as this workspace's IDs. */
export interface QuestionAbout {
  accountIds: string[];
  holdingIds: string[];
}

/** A ticker written as a whole word, in capitals as tickers are ("VTI", not "vti" in prose). */
const symbolIn = (text: string, symbol: string | undefined) =>
  !!symbol && symbol.length >= 2 && new RegExp(`(?<![\\w])${symbol.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\w])`).test(text);
const words = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();

/**
 * The accounts and holdings a question names by their own names (a run in this workspace, where the tools gave real
 * names). Short names (under four characters) aren't matched, so "IRA" in prose never picks an account named "IRA".
 */
export function aboutByName(text: string, accounts: Pick<Account, "id" | "name">[], holdings: Pick<Holding, "id" | "assetName" | "identifier">[]): QuestionAbout {
  const t = ` ${words(text)} `;
  const has = (name: string | undefined) => !!name && words(name).length >= 4 && t.includes(words(name));
  return {
    accountIds: accounts.filter((a) => has(a.name)).map((a) => a.id),
    holdingIds: holdings.filter((h) => has(h.assetName) || symbolIn(text, h.identifier?.type === "ticker" ? h.identifier.value : undefined)).map((h) => h.id),
  };
}

export interface QuestionRows {
  kinds: QuestionFactKind[];
  /** Accounts whose tax treatment the question asks about. */
  accounts: Account[];
  /** Holdings whose cost basis the question asks about (never cash or liabilities). */
  holdings: Holding[];
  /** Whether the rows are the ones the question named (false: it named none, so every account or holding in scope). */
  named: boolean;
}

/**
 * The rows the answer card shows: what the question named, else everything in the decision's scope it could be about.
 * Named accounts bring their holdings for a cost-basis question; named holdings bring their accounts for a tax one.
 */
export function questionRows(
  text: string,
  about: QuestionAbout | null | undefined,
  ws: { accounts: Account[]; holdings: Holding[] },
  scopeAccountIds: string[] | null
): QuestionRows {
  const kinds = questionFactKinds(text);
  const inScope = (id: string) => scopeAccountIds == null || scopeAccountIds.includes(id);
  const scopeAccounts = ws.accounts.filter((a) => inScope(a.id));
  const scopeHoldings = ws.holdings.filter((h) => inScope(h.accountId));
  const named = about && (about.accountIds.length > 0 || about.holdingIds.length > 0) ? about : aboutByName(text, scopeAccounts, scopeHoldings);
  const namedAccounts = scopeAccounts.filter((a) => named.accountIds.includes(a.id));
  const namedHoldings = named.holdingIds.map((id) => scopeHoldings.find((h) => h.id === id)).filter((h): h is Holding => !!h);
  const anyNamed = namedAccounts.length > 0 || namedHoldings.length > 0;

  let accounts: Account[] = [];
  if (kinds.includes("account_tax_treatment")) {
    if (!anyNamed) accounts = scopeAccounts;
    else {
      const ids = new Set([...namedAccounts.map((a) => a.id), ...namedHoldings.map((h) => h.accountId)]);
      accounts = scopeAccounts.filter((a) => ids.has(a.id));
    }
  }
  let holdings: Holding[] = [];
  if (kinds.includes("cost_basis")) {
    if (namedHoldings.length > 0) holdings = namedHoldings;
    else if (namedAccounts.length > 0) holdings = scopeHoldings.filter((h) => namedAccounts.some((a) => a.id === h.accountId));
    else holdings = scopeHoldings;
    holdings = holdings.filter(hasCostBasisQuestion);
  }
  return { kinds, accounts, holdings, named: anyNamed };
}
