import type { Account, Holding } from "@/domain/types";
import { COST_BASIS_DECIMALS, costBasisCents, costBasisStatus, hasCostBasisQuestion, taxTreatmentStatus } from "@/engines/taxFacts";
import { questionReferences } from "./shareReferences";

// Advisor UX phase 1 (finding 1 of the 4 December 2026 review): Claude's clarifying question, answered where it is
// shown. This reads which of the facts Stratovell records the question asks about, and which accounts and holdings it
// is about, so the answer card can show the facts on file beside them and take the missing answers. It decides nothing
// and records nothing: the advisor answers, and the answer is saved to the account or holding itself.
//
// Codex's review of 54743d3:
//   - Finding 1: a question's references are resolved against the share it came through (connectorMask, from the
//     share's own index), never the workspace's current order. If any named reference can't be resolved completely,
//     the card names it and shows nothing to edit. Only a question that names nothing shows everything in scope.
//   - Finding 4: the card opens for what the question asks: an account's tax treatment in so many words, or a
//     holding's cost basis. An account type (IRA, Roth, 401(k), pension) or a retirement or withdrawal question is
//     about the client's objectives, not a fact recorded here. "Share answer with Claude" follows an actual answer:
//     a displayed fact that differs from the one Claude had when it asked.

export type QuestionFactKind = "account_tax_treatment" | "cost_basis";

// How an account is taxed, asked in so many words. Account types (IRA, Roth, 401(k), pension) don't say it, and
// "taxable income", "a taxable event" or "tax-free income" are about something else.
const TAX_TREATMENT = /\b(?:taxable(?!\s+(?:income|events?|gains?|distributions?|withdrawals?|amounts?|interest|dividends?))|non-?taxable|tax[- ]deferred|tax[- ]exempt|tax[- ]free(?!\s+(?:income|interest|yield|dividends?))|tax[- ]advantaged|tax[- ]sheltered|tax treatment|tax status)\b/i;
const COST_BASIS = /\b(?:cost[- ]basis|tax basis|book cost|unreali[sz]ed (?:gains?|loss(?:es)?)|embedded (?:gains?|loss(?:es)?)|purchase (?:price|cost)s?)\b/i;
// What the client's objectives answer: timing, withdrawals, income, liquidity, horizon and risk.
const BRIEF = /\b(?:retire(?:s|d|ment)?|withdraw(?:s|al|als|ing)?|draw(?:ing)? down|income (?:need|needs|requirement)|liquidity|time horizon|horizon|risk tolerance|spending|cash needs?)\b/i;

/** The recorded facts a question asks about, in a fixed order; none when it asks about something else. */
export function questionFactKinds(text: string): QuestionFactKind[] {
  const out: QuestionFactKind[] = [];
  if (TAX_TREATMENT.test(text)) out.push("account_tax_treatment");
  if (COST_BASIS.test(text)) out.push("cost_basis");
  return out;
}

/** Whether a question also asks about the client's objectives (answered in Client objectives, not on the card). */
export const questionAsksBrief = (text: string) => BRIEF.test(text);

/** A reference Claude's question names that couldn't be resolved completely: as written, and the labels missing. */
export interface UnresolvedReference {
  written: string;
  /** The labels it names that weren't in what was shared ("Holding 99"); empty when the phrase can't be read whole. */
  missing: string[];
}

/** The accounts and holdings a question names, as this workspace's IDs. */
export interface QuestionAbout {
  accountIds: string[];
  holdingIds: string[];
  /** References that couldn't be resolved against the share: the card withholds every edit and names them. */
  unresolved?: UnresolvedReference[];
  /**
   * Each fact as Claude had it when it asked (by this workspace's account or holding ID): from the share's own inputs,
   * or for a run on this page, from the request. An answer is a displayed fact that differs from it.
   */
  factsWhenAsked?: Record<string, string | null>;
}

/** A recorded fact as a comparable value: the value, "unknown", or null when nothing is recorded. */
export function accountFact(a: Pick<Account, "taxTreatment">): string | null {
  const t = taxTreatmentStatus(a);
  return t.status === "recorded" ? t.value : t.status === "unknown" ? "unknown" : null;
}
export function holdingFact(h: Pick<Holding, "costBasis" | "costBasisUnknown" | "currency">): string | null {
  const c = costBasisStatus(h);
  // The one precision rule: compared in whole cents, as entered and as fingerprinted.
  return c.status === "recorded" ? `${c.currency} ${(costBasisCents(c.amount!) / 100).toFixed(COST_BASIS_DECIMALS)}` : c.status === "unknown" ? "unknown" : null;
}

/** Every in-scope fact a question could ask about, keyed by ID: the baseline an answer is measured against. */
export function factsOf(ws: { accounts: Pick<Account, "id" | "taxTreatment">[]; holdings: Pick<Holding, "id" | "costBasis" | "costBasisUnknown" | "currency">[] }): Record<string, string | null> {
  return Object.fromEntries([...ws.accounts.map((a) => [a.id, accountFact(a)] as const), ...ws.holdings.map((h) => [h.id, holdingFact(h)] as const)]);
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
  /** References that need clarification: when any, there are no rows (nothing is offered to edit). */
  unresolved: UnresolvedReference[];
  /** Whether the question also asks about the client's objectives. */
  asksBrief: boolean;
}

/**
 * The rows the answer card shows: what the question named, else (only when it names nothing) everything in the
 * decision's scope it could be about. Named accounts bring their holdings for a cost-basis question; named holdings
 * bring their accounts for a tax one. A reference that can't be resolved completely withholds every row.
 */
export function questionRows(
  text: string,
  about: QuestionAbout | null | undefined,
  ws: { accounts: Account[]; holdings: Holding[] },
  scopeAccountIds: string[] | null
): QuestionRows {
  const kinds = questionFactKinds(text);
  const asksBrief = questionAsksBrief(text);
  const none = (unresolved: UnresolvedReference[]): QuestionRows => ({ kinds, accounts: [], holdings: [], named: true, unresolved, asksBrief });
  if (about?.unresolved?.length) return none(about.unresolved);
  const inScope = (id: string) => scopeAccountIds == null || scopeAccountIds.includes(id);
  const scopeAccounts = ws.accounts.filter((a) => inScope(a.id));
  const scopeHoldings = ws.holdings.filter((h) => inScope(h.accountId));
  // Share labels ("Holding 3") mean something only through the share they came from: without its resolution, a
  // question that uses them can't be matched here, so it is clarified rather than guessed.
  const labelled = questionReferences(text);
  const resolvedByShare = !!about && (about.accountIds.length > 0 || about.holdingIds.length > 0);
  if (labelled.length > 0 && !resolvedByShare) return none(labelled.map((r) => ({ written: r.written, missing: [] })));
  const named = resolvedByShare ? about! : aboutByName(text, scopeAccounts, scopeHoldings);
  const namedAccounts = scopeAccounts.filter((a) => named.accountIds.includes(a.id));
  const namedHoldings = named.holdingIds.map((id) => scopeHoldings.find((h) => h.id === id)).filter((h): h is Holding => !!h);
  // A named account or holding that is no longer in this proposal's scope is a reference that can't be resolved.
  const gone = [...named.accountIds.filter((id) => !namedAccounts.some((a) => a.id === id)), ...named.holdingIds.filter((id) => !namedHoldings.some((h) => h.id === id))];
  if (gone.length > 0) return none([{ written: "", missing: [] }]);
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
  return { kinds, accounts, holdings, named: anyNamed, unresolved: [], asksBrief };
}

/**
 * The displayed facts the advisor actually answered: each differs from the fact Claude had when it asked and is now
 * recorded (a value, or Unknown). Without a baseline nothing counts as answered, so an unrelated edit never offers
 * "Share answer with Claude".
 */
export function answeredRows(rows: Pick<QuestionRows, "accounts" | "holdings">, factsWhenAsked: Record<string, string | null> | undefined): { kind: QuestionFactKind; id: string }[] {
  if (!factsWhenAsked) return [];
  const changed = (id: string, now: string | null) => now !== null && now !== (factsWhenAsked[id] ?? null);
  return [
    ...rows.accounts.filter((a) => changed(a.id, accountFact(a))).map((a) => ({ kind: "account_tax_treatment" as const, id: a.id })),
    ...rows.holdings.filter((h) => changed(h.id, holdingFact(h))).map((h) => ({ kind: "cost_basis" as const, id: h.id })),
  ];
}

/** The clarification the card shows for references it couldn't resolve, in one place. */
export function clarification(unresolved: UnresolvedReference[]): string {
  const written = unresolved.filter((u) => u.written);
  if (written.length === 0) return "An account or holding Claude's question names is no longer in this proposal's scope, so nothing is offered to edit here until it's clear.";
  const quoted = [...new Set(written.map((u) => `\u201c${u.written}\u201d`))].join(", ");
  const missing = [...new Set(written.flatMap((u) => u.missing))];
  const why = missing.length ? `${missing.join(", ")} ${missing.length === 1 ? "wasn't" : "weren't"} in what you shared` : "Stratovell can't tell exactly which account or holding that means";
  return `Claude's question names ${quoted}, and ${why}, so nothing is offered to edit here until it's clear.`;
}

/** A result whose question keeps the facts the analysis read (a run on this page), unless it already has them. */
export function withFactsWhenAsked<R extends { allocation?: { question?: { about?: QuestionAbout } | null } | null }>(r: R, facts: Record<string, string | null>): R {
  const q = r.allocation?.question;
  if (!q || q.about?.factsWhenAsked) return r;
  return { ...r, allocation: { ...r.allocation!, question: { ...q, about: { accountIds: [], holdingIds: [], ...q.about, factsWhenAsked: facts } } } };
}
