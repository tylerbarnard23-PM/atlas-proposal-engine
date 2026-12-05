import type { Account, Holding } from "@/domain/types";
import { COST_BASIS_DECIMALS, costBasisStatus, hasCostBasisQuestion, taxTreatmentStatus } from "@/engines/taxFacts";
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
  /**
   * Why a name (a run on this page) can't be resolved: it matches more than one account or holding, or one outside
   * this proposal's scope. Absent for a share label.
   */
  reason?: "ambiguous" | "out_of_scope";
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
  // The one precision rule: costBasisStatus reads the cents value, as entered, shared and fingerprinted.
  return c.status === "recorded" ? `${c.currency} ${c.amount!.toFixed(COST_BASIS_DECIMALS)}` : c.status === "unknown" ? "unknown" : null;
}

/** Every in-scope fact a question could ask about, keyed by ID: the baseline an answer is measured against. */
export function factsOf(ws: { accounts: Pick<Account, "id" | "taxTreatment">[]; holdings: Pick<Holding, "id" | "costBasis" | "costBasisUnknown" | "currency">[] }): Record<string, string | null> {
  return Object.fromEntries([...ws.accounts.map((a) => [a.id, accountFact(a)] as const), ...ws.holdings.map((h) => [h.id, holdingFact(h)] as const)]);
}

/** A ticker written as a whole word, in capitals as tickers are ("VTI", not "vti" in prose). */
const symbolIn = (text: string, symbol: string | undefined) =>
  !!symbol && symbol.length >= 2 && new RegExp(`(?<![\\w])${symbol.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\w])`).test(text);
// Words as written, lowercased, without the punctuation around them ("(VTI)", "Brokerage?", "Inc." → "vti",
// "brokerage", "inc"), so a name is matched as a run of whole words.
const tokens = (s: string) =>
  s
    .toLowerCase()
    .split(/\s+/)
    .map((w) => w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ""))
    .filter(Boolean);
const startsOf = (hay: string[], run: string[]) => {
  const out: number[] = [];
  for (let i = 0; i + run.length <= hay.length; i++) if (run.every((w, j) => hay[i + j] === w)) out.push(i);
  return out;
};
/** Long enough to be a name rather than a word in prose (four characters or more). */
const nameLike = (run: string[]) => run.join(" ").length >= 4;

/**
 * The accounts and holdings a question names by their own names (a run in this workspace, where the tools gave real
 * names). Short names (under four characters) aren't matched, so "IRA" in prose never picks an account named "IRA".
 *
 * The re-review of ae608a8: the investment's name, its ticker and the account named with it are read together.
 *   - Accounts: the full name, or two or more of its words in a row that name that account alone ("the Joint
 *     Brokerage" for "Okafor Joint Brokerage"). A full name shared by two accounts is ambiguous.
 *   - Investments: each name or ticker written is a mention. Mentions that can mean the same holdings (the name and
 *     its ticker, "Vanguard Total Stock Market ETF (VTI)") are one reference, matching what they all match.
 *   - A reference matching one holding names it. Matching several, it names the ones in the named accounts, one per
 *     account ("VTI in the Joint Brokerage" is the joint account's VTI). Otherwise it is ambiguous: reported, never
 *     guessed, and the card asks before offering anything to edit.
 *   - A longer name that contains a shorter one counts once.
 */
export function aboutByName(text: string, accounts: Pick<Account, "id" | "name">[], holdings: Pick<Holding, "id" | "accountId" | "assetName" | "identifier">[]): QuestionAbout {
  const T = tokens(text);
  const used = new Set<number>();
  const take = (run: string[]) => {
    const at = startsOf(T, run).filter((i) => run.every((_, j) => !used.has(i + j)));
    at.forEach((i) => run.forEach((_, j) => used.add(i + j)));
    return at;
  };
  // Full names first, longest first, so "Vanguard Total Stock Market ETF" isn't also read as "Vanguard Total Stock".
  const fullNames = [...new Map([...accounts.map((a) => a.name), ...holdings.map((h) => h.assetName)].filter((n): n is string => !!n).map((n) => [tokens(n).join(" "), n] as const)).entries()]
    .map(([key]) => tokens(key))
    .filter(nameLike)
    .sort((a, b) => b.length - a.length);
  const found = new Map<string, number>(); // a full name written → where it first appears
  for (const run of fullNames) {
    const at = take(run);
    if (at.length) found.set(run.join(" "), at[0]);
  }
  const unresolved: UnresolvedReference[] = [];
  const key = (n: string | undefined) => (n ? tokens(n).join(" ") : "");

  const accountIds: string[] = [];
  for (const [n] of found) {
    const matches = accounts.filter((a) => key(a.name) === n);
    if (matches.length > 1) unresolved.push({ written: matches[0].name!, missing: [], reason: "ambiguous" });
    else if (matches.length === 1) accountIds.push(matches[0].id);
  }
  // Two or more of an account's words in a row, naming that account alone, in words no full name took.
  for (const a of accounts) {
    if (accountIds.includes(a.id) || !a.name) continue;
    const w = tokens(a.name);
    for (let len = w.length - 1; len >= 2 && !accountIds.includes(a.id); len--) {
      for (let i = 0; i + len <= w.length; i++) {
        const run = w.slice(i, i + len);
        if (!nameLike(run)) continue;
        const elsewhere = accounts.some((b) => b.id !== a.id && b.name && startsOf(tokens(b.name), run).length > 0);
        if (elsewhere) continue;
        if (startsOf(T, run).some((s) => run.every((_, j) => !used.has(s + j)))) {
          accountIds.push(a.id);
          break;
        }
      }
    }
  }

  // Each investment mention: what it matches, where it was written, and how.
  type Mention = { shown: string; at: number; ids: Set<string> };
  const mentions: Mention[] = [];
  for (const [n, at] of found) {
    const ids = holdings.filter((h) => key(h.assetName) === n).map((h) => h.id);
    if (ids.length) mentions.push({ shown: holdings.find((h) => h.id === ids[0])!.assetName, at, ids: new Set(ids) });
  }
  for (const t of new Set(holdings.map((h) => (h.identifier?.type === "ticker" ? h.identifier.value : undefined)).filter((x): x is string => symbolIn(text, x)))) {
    const ids = holdings.filter((h) => h.identifier?.type === "ticker" && h.identifier.value === t).map((h) => h.id);
    const at = T.indexOf(t.toLowerCase());
    mentions.push({ shown: t, at: at < 0 ? T.length : at, ids: new Set(ids) });
  }
  mentions.sort((a, b) => a.at - b.at);
  // Mentions that can mean the same holdings are one reference.
  const groups: Mention[][] = [];
  for (const m of mentions) {
    const joined = groups.filter((g) => g.some((x) => [...x.ids].some((id) => m.ids.has(id))));
    const merged = [...joined.flat(), m];
    for (const g of joined) groups.splice(groups.indexOf(g), 1);
    groups.push(merged);
  }
  groups.sort((a, b) => Math.min(...a.map((x) => x.at)) - Math.min(...b.map((x) => x.at)));
  const holdingIds: string[] = [];
  for (const g of groups) {
    const all = g.map((x) => x.ids);
    const common = [...all[0]].filter((id) => all.every((ids) => ids.has(id)));
    const candidates = holdings.filter((h) => common.includes(h.id));
    const within = candidates.filter((h) => accountIds.includes(h.accountId));
    const onePerAccount = within.length > 0 && new Set(within.map((h) => h.accountId)).size === within.length;
    const named = candidates.length === 1 ? candidates : onePerAccount ? within : null;
    if (named) named.forEach((h) => !holdingIds.includes(h.id) && holdingIds.push(h.id));
    else unresolved.push({ written: g.map((x) => x.shown).join(" / "), missing: [], reason: "ambiguous" });
  }
  return { accountIds, holdingIds, ...(unresolved.length ? { unresolved } : {}) };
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
  // Names are read against the whole workspace, so one outside this proposal's scope is reported, not skipped.
  const named = resolvedByShare ? about! : aboutByName(text, ws.accounts, ws.holdings);
  if (named.unresolved?.length) return none(named.unresolved);
  const namedAccounts = scopeAccounts.filter((a) => named.accountIds.includes(a.id));
  const namedHoldings = named.holdingIds.map((id) => scopeHoldings.find((h) => h.id === id)).filter((h): h is Holding => !!h);
  // A named account or holding that is no longer in this proposal's scope is a reference that can't be resolved.
  const gone = [...named.accountIds.filter((id) => !namedAccounts.some((a) => a.id === id)), ...named.holdingIds.filter((id) => !namedHoldings.some((h) => h.id === id))];
  if (gone.length > 0) {
    if (resolvedByShare) return none([{ written: "", missing: [] }]);
    const nameOf = (id: string) => ws.accounts.find((a) => a.id === id)?.name ?? ws.holdings.find((h) => h.id === id)?.assetName ?? "";
    return none(gone.map((id) => ({ written: nameOf(id), missing: [], reason: "out_of_scope" as const })));
  }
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
  const reasons = new Set(written.map((u) => u.reason));
  const why = missing.length
    ? `${missing.join(", ")} ${missing.length === 1 ? "wasn't" : "weren't"} in what you shared`
    : reasons.size === 1 && reasons.has("ambiguous")
      ? `${written.length === 1 ? "that matches" : "each of those matches"} more than one account or holding here, and Stratovell can't tell which one Claude means`
      : reasons.size === 1 && reasons.has("out_of_scope")
        ? `${written.length === 1 ? "that isn't" : "those aren't"} in this proposal's scope`
        : "Stratovell can't tell exactly which account or holding that means";
  return `Claude's question names ${quoted}, and ${why}, so nothing is offered to edit here until it's clear.`;
}

/** A result whose question keeps the facts the analysis read (a run on this page), unless it already has them. */
export function withFactsWhenAsked<R extends { allocation?: { question?: { about?: QuestionAbout } | null } | null }>(r: R, facts: Record<string, string | null>): R {
  const q = r.allocation?.question;
  if (!q || q.about?.factsWhenAsked) return r;
  return { ...r, allocation: { ...r.allocation!, question: { ...q, about: { accountIds: [], holdingIds: [], ...q.about, factsWhenAsked: facts } } } };
}
