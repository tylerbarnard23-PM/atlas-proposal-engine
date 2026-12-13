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
//     about the client's objectives, not a fact recorded here. "Go to sharing" follows an actual answer:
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
   * Why a reference can't be resolved: it matches more than one account or holding, one outside this proposal's
   * scope, or an investment the account written with it doesn't hold (not_in_account). Absent for a share label that
   * can't be read or wasn't shared.
   */
  reason?: "ambiguous" | "out_of_scope" | "not_in_account";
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

/** One word as written: lowercased without the punctuation around it or a possessive "'s", and where it sits. */
export interface Word {
  w: string;
  /** The word in its own case, for tickers ("VTI", not "vti" in prose). */
  raw: string;
  start: number;
  end: number;
  /** Written as a possessive ("the Rollover IRA's"). */
  poss: boolean;
  /** A question mark, exclamation mark or semicolon follows it: a qualifier doesn't reach past it. */
  brk: boolean;
}
// Words as written, lowercased, without the punctuation around them ("(VTI)", "Brokerage?", "Inc." → "vti",
// "brokerage", "inc"), so a name is matched as a run of whole words, and where each one is, so the words between two
// names can be read.
export function wordsOf(text: string): Word[] {
  const out: Word[] = [];
  // A slash separates words too ("VTI/BND" names both).
  for (const m of text.matchAll(/[^\s/]+/g)) {
    const at = m.index ?? 0;
    const lead = /^[^\p{L}\p{N}]*/u.exec(m[0])![0].length;
    let core = m[0].slice(lead).replace(/[^\p{L}\p{N}]+$/u, "");
    const trail = m[0].slice(lead + core.length);
    const poss = core.length > 2 && /['’]s$/i.test(core);
    if (poss) core = core.slice(0, -2);
    if (!core) {
      if (out.length && /[?!;]/.test(m[0])) out[out.length - 1].brk = true;
      continue;
    }
    out.push({ w: core.toLowerCase(), raw: core, start: at + lead, end: at + lead + core.length, poss, brk: /[?!;]/.test(trail) });
  }
  return out;
}
const tokens = (s: string) => wordsOf(s).map((x) => x.w);
const startsOf = (hay: string[], run: string[]) => {
  const out: number[] = [];
  for (let i = 0; i + run.length <= hay.length; i++) if (run.every((w, j) => hay[i + j] === w)) out.push(i);
  return out;
};
/** Long enough to be a name rather than a word in prose (four characters or more). */
const nameLike = (run: string[]) => run.join(" ").length >= 4;

/** An investment or an account a question names, as the words it spans (first and last, inclusive). */
export interface NamedSpan {
  kind: "investment" | "account";
  from: number;
  to: number;
  /** What it can mean: holding IDs for an investment, account IDs for an account (more than one: ambiguous). */
  ids: string[];
}
/** The account(s) an investment is written with, and the words that say so (from the investment to the last account). */
export type Qualifier = { from: number; to: number } & ({ accounts: string[] } | { every: "both" | "all" });

// The words that may sit between an investment and the account it is in.
const PREP = new Set(["in", "at", "held", "within", "inside", "from", "under", "of", "for"]);
const FILL = new Set(["the", "my", "your", "their", "his", "her", "its", "our", "this", "that", "these", "those", "client", "clients", "which", "is", "are", "currently", "also", "holding", "holdings", "position", "positions", "shares", "stake"]);
// Between the accounts of one qualifier ("in the Joint Brokerage account and the Rollover IRA").
const JOIN = new Set(["and", "or", "plus", "also", "as", "well", "account", "accounts"]);
// "both accounts", "all three accounts", "each of the accounts".
const QUANT = new Set(["both", "all", "each", "every"]);
const QFILL = new Set(["of", "the", "my", "your", "their", "client", "clients", "two", "three", "four", "five", "these", "those"]);
// Between investments that share the qualifier written after the last of them ("Apple Inc. and VTI in the …").
const SHARE = new Set(["and", "or", "plus", "as", "well", "also"]);

/**
 * Codex's re-review of 63e6c4f: which account(s) each investment is written with, read in the order the words are
 * written. A named account qualifies only the investment it is written with:
 *   - after it, through a preposition: "VTI in the Joint Brokerage", "VTI in the Joint Brokerage and the Rollover IRA";
 *   - before it, as a possessive: "the Rollover IRA's VTI";
 *   - "VTI in both accounts" (every: "both") or "in all accounts" (every: "all");
 *   - investments listed before a qualified one share it: "Apple Inc. and VTI in the Joint Brokerage".
 * A qualifier stops at the next investment, at any other word and at a question mark, so "VTI in the Joint Brokerage
 * and BND in the Rollover IRA" pairs each with its own account and "VTI in the Joint Brokerage and BND" leaves BND
 * unqualified. An investment with no qualifier has none: an account named elsewhere in the question doesn't narrow it.
 */
export function qualifiersOf(words: Word[], spans: NamedSpan[]): Map<NamedSpan, Qualifier> {
  const sorted = [...spans].sort((a, b) => a.from - b.from);
  const startAt = new Map(sorted.map((s) => [s.from, s] as const));
  const out = new Map<NamedSpan, Qualifier>();
  const after = (s: NamedSpan): Qualifier | null => {
    const accounts: NamedSpan[] = [];
    let prep = false;
    for (let k = s.to + 1; k < words.length && !words[k - 1].brk; ) {
      const t = startAt.get(k);
      if (t) {
        if (t.kind !== "account" || !prep) break;
        accounts.push(t);
        k = t.to + 1;
        continue;
      }
      const w = words[k].w;
      if (PREP.has(w)) prep = true;
      else if (QUANT.has(w) && prep && accounts.length === 0) {
        let j = k + 1;
        while (j < words.length && !startAt.has(j) && !words[j - 1].brk && QFILL.has(words[j].w)) j++;
        if (j < words.length && !startAt.has(j) && !words[j - 1].brk && /^accounts?$/.test(words[j].w)) return { from: s.from, to: j, every: w === "both" ? "both" : "all" };
        // Otherwise a connective before the accounts it names ("both the Joint Brokerage and the Rollover IRA").
      } else if (!FILL.has(w) && !(accounts.length > 0 && JOIN.has(w))) break;
      k++;
    }
    if (!accounts.length) return null;
    return { from: s.from, to: accounts[accounts.length - 1].to, accounts: [...new Set(accounts.flatMap((a) => a.ids))] };
  };
  for (const s of sorted) {
    if (s.kind !== "investment") continue;
    const q = after(s);
    // The account just before it, as a possessive ("the Rollover IRA's VTI").
    const before = sorted.find((a) => a.kind === "account" && a.to === s.from - 1 && words[a.to].poss);
    if (before) {
      const ids = [...new Set([...before.ids, ...(q && "accounts" in q ? q.accounts : [])])];
      out.set(s, { from: before.from, to: q?.to ?? s.to, accounts: ids });
    } else if (q) out.set(s, q);
  }
  // Investments listed before a qualified one share its qualifier, last first so a whole list shares it.
  for (let i = sorted.length - 2; i >= 0; i--) {
    const s = sorted[i];
    const n = sorted[i + 1];
    if (s.kind !== "investment" || n.kind !== "investment" || out.has(s) || !out.has(n)) continue;
    const gap = words.slice(s.to, n.from);
    if (gap.some((w) => w.brk) || gap.slice(1).some((w) => !SHARE.has(w.w))) continue;
    const q = out.get(n)!;
    out.set(s, { ...q, from: s.from });
  }
  return out;
}

/** The words a span covers, as written, with a bracket it opens closed ("Vanguard Total Stock Market ETF (VTI)"). */
function writtenOf(text: string, words: Word[], from: number, to: number): string {
  let end = words[to].end;
  const opened = (s: string) => (s.match(/\(/g)?.length ?? 0) - (s.match(/\)/g)?.length ?? 0);
  if (opened(text.slice(words[from].start, end)) > 0 && text.charAt(end) === ")") end += 1;
  return text.slice(words[from].start, end);
}

/**
 * The accounts and holdings a question names by their own names (a run in this workspace, where the tools gave real
 * names). Short names (under four characters) aren't matched, so "IRA" in prose never picks an account named "IRA".
 *
 * The re-reviews of ae608a8 and 63e6c4f: the investment's name, its ticker and the account written with it are read
 * together, by where each is written.
 *   - Accounts: the full name, or two or more of its words in a row that name that account alone ("the Joint
 *     Brokerage" for "Okafor Joint Brokerage"). A full name shared by two accounts is ambiguous.
 *   - Investments: each name or ticker written is a mention. A name and its ticker written together ("Vanguard Total
 *     Stock Market ETF (VTI)") are one reference, matching what both match.
 *   - An investment written with an account (qualifiersOf) is the one in that account: none there, it isn't held there
 *     (not_in_account); more than one, it is ambiguous. Written with two accounts, it is one in each.
 *   - An investment written with no account names a holding only when it matches exactly one; otherwise it is ambiguous.
 *   - Whatever can't be resolved is reported, never guessed, and the card asks before offering anything to edit.
 *   - A longer name that contains a shorter one counts once.
 */
export function aboutByName(text: string, accounts: Pick<Account, "id" | "name">[], holdings: Pick<Holding, "id" | "accountId" | "assetName" | "identifier">[]): QuestionAbout {
  const W = wordsOf(text);
  const T = W.map((x) => x.w);
  const used = new Set<number>();
  const spans: NamedSpan[] = [];
  const take = (run: string[]) => {
    const at = startsOf(T, run).filter((i) => run.every((_, j) => !used.has(i + j)));
    at.forEach((i) => run.forEach((_, j) => used.add(i + j)));
    return at;
  };
  const key = (n: string | undefined) => (n ? tokens(n).join(" ") : "");
  // Full names first, longest first, so "Vanguard Total Stock Market ETF" isn't also read as "Vanguard Total Stock".
  const fullNames = [...new Set([...accounts.map((a) => key(a.name)), ...holdings.map((h) => key(h.assetName))].filter(Boolean))]
    .map((k) => k.split(" "))
    .filter(nameLike)
    .sort((a, b) => b.length - a.length);
  for (const run of fullNames) {
    const n = run.join(" ");
    const acc = accounts.filter((a) => key(a.name) === n).map((a) => a.id);
    const hold = holdings.filter((h) => key(h.assetName) === n).map((h) => h.id);
    for (const i of take(run)) spans.push(acc.length ? { kind: "account", from: i, to: i + run.length - 1, ids: acc } : { kind: "investment", from: i, to: i + run.length - 1, ids: hold });
  }
  // Two or more of an account's words in a row, naming that account alone, in words no full name took.
  for (const a of accounts) {
    if (!a.name) continue;
    const w = tokens(a.name);
    for (let len = w.length - 1; len >= 2; len--) {
      for (let i = 0; i + len <= w.length; i++) {
        const run = w.slice(i, i + len);
        if (!nameLike(run)) continue;
        if (accounts.some((b) => b.id !== a.id && b.name && startsOf(tokens(b.name), run).length > 0)) continue;
        for (const s of take(run)) spans.push({ kind: "account", from: s, to: s + len - 1, ids: [a.id] });
      }
    }
  }
  // Tickers, written as a whole word in capitals as tickers are.
  const tickers = new Map<string, string[]>();
  for (const h of holdings) {
    const t = h.identifier?.type === "ticker" ? h.identifier.value : undefined;
    if (t && t.length >= 2) tickers.set(t, [...(tickers.get(t) ?? []), h.id]);
  }
  W.forEach((x, i) => {
    if (!used.has(i) && tickers.has(x.raw)) {
      used.add(i);
      spans.push({ kind: "investment", from: i, to: i, ids: tickers.get(x.raw)! });
    }
  });
  spans.sort((a, b) => a.from - b.from);
  // A name and its ticker written together ("Vanguard Total Stock Market ETF (VTI)", "VTI, ticker" aside) are one
  // reference, meaning what both mean; written together but meaning different holdings, it is ambiguous.
  const merged: NamedSpan[] = [];
  for (const s of spans) {
    const p = merged[merged.length - 1];
    const between = p ? text.slice(W[p.to].end, W[s.from].start).replace(/\b(?:ticker|symbol)\b/gi, "").trim() : ",";
    if (p && p.kind === "investment" && s.kind === "investment" && !W[p.to].brk && /^[(\[:\-–—]*$/.test(between)) {
      merged[merged.length - 1] = { ...p, to: s.to, ids: p.ids.filter((id) => s.ids.includes(id)) };
    } else merged.push(s);
  }

  const unresolved: UnresolvedReference[] = [];
  const accountIds: string[] = [];
  for (const s of merged.filter((x) => x.kind === "account")) {
    if (s.ids.length > 1) unresolved.push({ written: writtenOf(text, W, s.from, s.to), missing: [], reason: "ambiguous" });
    else if (!accountIds.includes(s.ids[0])) accountIds.push(s.ids[0]);
  }
  const qualifiers = qualifiersOf(W, merged);
  const holdingIds: string[] = [];
  for (const s of merged.filter((x) => x.kind === "investment")) {
    const candidates = holdings.filter((h) => s.ids.includes(h.id));
    const q = qualifiers.get(s);
    let named: typeof candidates | null = null;
    let reason: UnresolvedReference["reason"] = "ambiguous";
    if (!q) named = candidates.length === 1 ? candidates : null;
    else if ("every" in q) {
      const inAccounts = new Set(candidates.map((h) => h.accountId)).size;
      named = q.every === "all" ? (candidates.length ? candidates : null) : inAccounts === 2 && candidates.length === 2 ? candidates : null;
    } else {
      // Each account the investment is written with must hold exactly one of what it can mean.
      const per = q.accounts.map((a) => candidates.filter((h) => h.accountId === a));
      const ambiguousAccount = merged.some((a) => a.kind === "account" && a.ids.length > 1 && a.from >= q.from && a.to <= q.to);
      if (ambiguousAccount) named = null;
      else if (candidates.length > 0 && per.some((x) => x.length === 0)) reason = "not_in_account";
      else if (per.every((x) => x.length === 1)) named = per.flat();
    }
    if (named) named.forEach((h) => !holdingIds.includes(h.id) && holdingIds.push(h.id));
    else unresolved.push({ written: writtenOf(text, W, q ? q.from : s.from, q ? q.to : s.to), missing: [], reason });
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
  scopeAccountIds: string[] | null,
  /** Task 6: the facts Claude named (question.fields), when it named them; otherwise read from the wording. */
  kinds: QuestionFactKind[] = questionFactKinds(text)
): QuestionRows {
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
 * "Go to sharing" (the one share control).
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
        : reasons.size === 1 && reasons.has("not_in_account")
          ? written.length === 1
            ? "that investment isn't held in every account named with it"
            : "those investments aren't held in every account named with them"
          : "Stratovell can't tell exactly which account or holding that means";
  return `Claude's question names ${quoted}, and ${why}, so nothing is offered to edit here until it's clear.`;
}

/** A result whose question keeps the facts the analysis read (a run on this page), unless it already has them. */
export function withFactsWhenAsked<R extends { allocation?: { question?: { about?: QuestionAbout } | null } | null }>(r: R, facts: Record<string, string | null>): R {
  const q = r.allocation?.question;
  if (!q || q.about?.factsWhenAsked) return r;
  return { ...r, allocation: { ...r.allocation!, question: { ...q, about: { accountIds: [], holdingIds: [], ...q.about, factsWhenAsked: facts } } } };
}
