// D4: figures a Copilot answer states, checked against the typed figures the
// engine tools returned in the same run. A model is told to cite tool
// results; this checks it in code, by value, unit, currency and sign:
// - a money claim needs a money result in the same currency;
// - a percentage needs a percentage result (or a fraction, as its percentage);
// - a claim with a written sign (+ or -) needs a result with that sign.
// What can't be decided is reported as unchecked, never as matched: a bare
// number with no unit, or an unsigned amount the engine only has as a
// negative change (the wording may say "falls by"). A figure with no
// matching result is unsupported. It checks stated figures, not the
// reasoning around them.

import type { Recommendation } from "@/domain/types";
import { heldSentencesOf } from "@/engines/clientWording";
import { rateToReporting, type FxContext } from "@/engines/proposalEngine";

export type EvidenceUnit = "money" | "percent" | "ratio" | "other";

/** One engine figure: its value (signed), what it measures and, for money, its currency. */
export interface EvidenceValue {
  value: number;
  unit: EvidenceUnit;
  currency?: string;
  /** A signed change (delta, drift), not a level or a size: only these support a written "+" or "-". */
  change?: boolean;
  /**
   * #109: a figure the advisor recorded in the client brief (a planned
   * withdrawal, an income need): a client instruction, not an engine result.
   * A claim it alone supports is reported as client-stated, never matched.
   */
  source?: "client_brief" | "ai_proposal" | "requested" | "trade";
  /** For a client-stated amount: what it is (e.g. "planned withdrawal (within 1 year)"). Not used in matching. */
  label?: string;
}

export interface FigureCheck {
  /** Amounts, percentages and grouped numbers found in the checked text. */
  claims: number;
  /** Claims a typed engine result supports. */
  matched: number;
  /** Claims no engine result supports, as written. */
  unsupported: string[];
  /** Claims whose unit or direction can't be decided from the text, as written. */
  unchecked: string[];
  /** #109: claims that only restate a figure from the client brief (the advisor's records, not an engine result), as written. */
  clientStated: string[];
  /**
   * #119: claims that only restate the model's own proposal (its proposed weights, or a gap measured against
   * them): its judgment, never evidence for itself. Absent from older results.
   */
  proposal?: string[];
  /**
   * #119 (re-review finding 3): claims that only restate an amount someone asked for (a simulated or proposed
   * trade's requested size, or a refusal that restates it): a request, never a calculated value. Absent from older results.
   */
  requested?: string[];
  /**
   * UI polish PR 4 (O2): claims that restate the decision's own trades, as Stratovell built and checked them (a trade's
   * amount, or a group's total sold, bought or kept as cash). Supported, never flagged; reported apart from engine
   * results. Absent from older results.
   */
  trades?: string[];
}

/** A draft's trade as the figure check reads it: its amount, its currency and its group. */
type TradeDraft = Pick<Recommendation, "type" | "actionAmount" | "actionAmountUnit" | "currency" | "linked">;

const SOLD = new Set(["reduce", "sell"]);
const BOUGHT = new Set(["increase", "buy"]);
const cents = (n: number) => Math.round(n * 100) / 100;

/**
 * UI polish PR 4 (O2): the trades Stratovell built and evaluated for a decision (its drafts, never the model's raw legs)
 * as support for the figures that restate them. Each trade's amount; per linked group and currency, the total sold, the
 * total bought, and the difference (the cash the group keeps, or uses) when there is one. Sizes, not changes: they
 * support no written sign. An infeasible group builds no drafts, so its amounts support nothing.
 *
 * With the run's FX context (Codex review of #188): a trade saved in another currency than the reporting one (a
 * purchase paid from cash in that currency, converted at the recorded rate) also supports its reporting-currency
 * amount, which is what the decision asked for; and a group with such a trade also has its totals in the reporting
 * currency, when every one of its trades has a recorded rate. Without a rate, nothing is converted.
 */
export function tradeEvidence(drafts: readonly TradeDraft[], fx?: FxContext): EvidenceValue[] {
  const out: EvidenceValue[] = [];
  const groups = new Map<string, { currency: string; sold: number; bought: number; converted?: boolean; missing?: boolean }>();
  const add = (key: string, currency: string, type: string, amount: number) => {
    const g = groups.get(key) ?? { currency, sold: 0, bought: 0 };
    if (SOLD.has(type)) g.sold += amount;
    else if (BOUGHT.has(type)) g.bought += amount;
    groups.set(key, g);
    return g;
  };
  for (const d of drafts) {
    if (d.actionAmountUnit !== "amount" || d.actionAmount == null || !(d.actionAmount > 0) || !d.currency) continue;
    out.push({ value: d.actionAmount, unit: "money", currency: d.currency, source: "trade" });
    const foreign = !!fx && d.currency !== fx.reportingCurrency;
    const rate = foreign ? rateToReporting(fx!, d.currency) : null;
    const reporting = fx && !foreign ? d.actionAmount : rate != null ? cents(d.actionAmount * rate) : null;
    if (foreign && reporting != null) out.push({ value: reporting, unit: "money", currency: fx!.reportingCurrency, source: "trade" });
    if (!d.linked) continue;
    add(`${d.linked.groupId}|${d.currency}`, d.currency, d.type, d.actionAmount);
    if (!fx) continue;
    const r = add(`${d.linked.groupId}|=reporting`, fx.reportingCurrency, d.type, reporting ?? 0);
    if (foreign) r.converted = true;
    if (reporting == null) r.missing = true;
  }
  for (const [key, g] of groups) {
    if (key.endsWith("|=reporting") && (!g.converted || g.missing)) continue;
    const kept = cents(Math.abs(g.sold - g.bought));
    for (const v of [cents(g.sold), cents(g.bought), kept]) if (v >= 0.01) out.push({ value: v, unit: "money", currency: g.currency, source: "trade" });
  }
  return out;
}

// A currency amount ($1,234.56, USD 1,234, €1.2M, -$50.0K, +CHF 300, $250k,
// $1.2bn, $3 million), a percentage (12.5%, -0.4%), or a grouped number
// (1,234,567). Years and small bare integers are not claims.
// An amount takes every letter glued to it, and a known multiplier written as a
// separate word after spaces on the same line (k, m, b, bn, mn, mm, thousand,
// million, billion, in any case), so a multiplier is never left behind: neither
// "$250k" nor "$250 k" nor "$2.5 MILLION" is read at the smaller size. Letters
// glued to the amount that aren't a known multiplier make its size undecidable
// (see parse); an ordinary word after a space ("$250 more") is just prose.
const FIGURE =
  /(?<![\w.,])(?:[+\-−]\s?)?(?:US\$|CA\$|A\$|NZ\$|HK\$|S\$|[$€£¥]|\b(?:USD|EUR|GBP|CHF|JPY|CAD|AUD|NOK|SEK|DKK)\s?)\s?[+\-−]?\d[\d,]*(?:\.\d+)?(?:[A-Za-z]+|[^\S\r\n]+(?:[Tt][Hh][Oo][Uu][Ss][Aa][Nn][Dd]|[Mm][Ii][Ll][Ll][Ii][Oo][Nn]|[Bb][Ii][Ll][Ll][Ii][Oo][Nn]|[Bb][Nn]|[Mm][Nn]|[Mm][Mm]|[KkMmBb])\b)?|(?<![\w.,])[+\-−]?\d[\d,]*(?:\.\d+)?\s?%|(?<![\w.,])[+\-−]?\b\d{1,3}(?:,\d{3})+(?:\.\d+)?\b/g;

/** Amount multipliers, by their lowercase spelling (k and K, m and M, b and B are the same). */
const MULTIPLIER: Record<string, number> = { k: 1e3, thousand: 1e3, m: 1e6, mm: 1e6, mn: 1e6, million: 1e6, b: 1e9, bn: 1e9, billion: 1e9 };
const SYMBOL: Record<string, string> = { US$: "USD", CA$: "CAD", A$: "AUD", NZ$: "NZD", HK$: "HKD", S$: "SGD", $: "USD", "€": "EUR", "£": "GBP", "¥": "JPY" };

export interface Figure {
  text: string;
  /** Signed when a sign is written; otherwise the magnitude. */
  value: number;
  unit: "money" | "percent" | "number";
  currency?: string;
  signed: boolean;
  /** Half a unit of the last digit shown, in the figure's own scale. */
  tolerance: number;
}

function parse(text: string): Figure | null {
  const t = text.replace(/−/g, "-").trim();
  const percent = t.includes("%");
  const code = t.match(/\b(USD|EUR|GBP|CHF|JPY|CAD|AUD|NOK|SEK|DKK)\b/)?.[1];
  const symbol = t.match(/US\$|CA\$|A\$|NZ\$|HK\$|S\$|[$€£¥]/)?.[0];
  const currency = code ?? (symbol ? SYMBOL[symbol] : undefined);
  const negative = /^-|[$€£¥A-Z]\s?-/.test(t);
  const signed = negative || /^\+|[$€£¥A-Z]\s?\+/.test(t);
  const digits = t.match(/\d[\d,]*(?:\.\d+)?/)?.[0];
  if (!digits) return null;
  // Letters after the number: a multiplier, or something that isn't one.
  const suffix = percent ? undefined : t.slice(t.indexOf(digits) + digits.length).trim();
  const known = suffix ? MULTIPLIER[suffix.toLowerCase()] : 1;
  const plain = digits.replace(/,/g, "");
  const magnitude = Number(plain);
  if (!Number.isFinite(magnitude)) return null;
  const decimals = plain.includes(".") ? plain.split(".")[1].length : 0;
  // An unknown suffix ("$250x", "$5km") leaves the size undecidable: no unit, so it is reported as unchecked, never matched.
  const scale = known ?? 1;
  const unit = percent ? "percent" : currency && known !== undefined ? "money" : "number";
  return { text: t, value: (negative ? -1 : 1) * magnitude * scale, unit, currency: unit === "money" ? currency : undefined, signed, tolerance: 0.5 * 10 ** -decimals * scale };
}

/** Every figure stated in a text, typed. */
export function parseFigures(text: string): Figure[] {
  const out: Figure[] = [];
  for (const m of text.matchAll(FIGURE)) {
    const f = parse(m[0]);
    if (f) out.push(f);
  }
  return out;
}

/**
 * The figures an engine wrote in its own words (an insight title's "60%"),
 * as evidence. A bare number carries no unit and supports nothing.
 */
export function figuresIn(text: string): EvidenceValue[] {
  return parseFigures(text).flatMap((f): EvidenceValue[] =>
    f.unit === "money" ? [{ value: f.value, unit: "money", currency: f.currency, change: f.signed }] : f.unit === "percent" ? [{ value: f.value, unit: "percent", change: f.signed }] : []
  );
}

type Verdict = "matched" | "unsupported" | "unchecked" | "client_stated" | "proposal" | "requested" | "trade";

// Engine evidence decides first; a claim only client-stated figures support is reported as such, and one only the
// model's own proposal supports (#119) as its proposal, never as matched.
function verdict(f: Figure, evidence: EvidenceValue[]): Verdict {
  const engine = engineVerdict(f, evidence.filter((e) => e.source == null));
  if (engine !== "unsupported") return engine;
  // PR 4 (O2): the decision's own trades, before what only the brief, the proposal or a request would support.
  if (engineVerdict(f, evidence.filter((e) => e.source === "trade")) === "matched") return "trade";
  if (engineVerdict(f, evidence.filter((e) => e.source === "client_brief")) === "matched") return "client_stated";
  if (engineVerdict(f, evidence.filter((e) => e.source === "ai_proposal")) === "matched") return "proposal";
  return engineVerdict(f, evidence.filter((e) => e.source === "requested")) === "matched" ? "requested" : "unsupported";
}

function engineVerdict(f: Figure, evidence: EvidenceValue[]): "matched" | "unsupported" | "unchecked" {
  if (f.unit === "number") return "unchecked";
  const tol = f.tolerance + Math.abs(f.value) * 1e-4;
  const typed = evidence.flatMap((e): { v: number; change: boolean }[] => {
    if (f.unit === "money") return e.unit === "money" && e.currency === f.currency ? [{ v: e.value, change: !!e.change }] : [];
    return e.unit === "percent" ? [{ v: e.value, change: !!e.change }] : e.unit === "ratio" ? [{ v: e.value * 100, change: !!e.change }] : [];
  });
  const candidates = typed.map((t) => t.v);
  // A written sign is a claim about direction: only a change of that sign, or a level that is itself negative (a liability), supports it.
  if (f.signed) return typed.some((t) => (t.change || (t.v < 0 && f.value < 0)) && Math.abs(t.v - f.value) <= tol) ? "matched" : "unsupported";
  if (candidates.some((v) => v >= 0 && Math.abs(v - f.value) <= tol)) return "matched";
  // Only a negative engine figure of this size: the direction is in the wording, which isn't checked.
  if (candidates.some((v) => v < 0 && Math.abs(-v - f.value) <= tol)) return "unchecked";
  return "unsupported";
}

/** Checks every stated figure in the texts against the typed evidence. */
export function checkFigures(texts: string[], evidence: EvidenceValue[][]): FigureCheck {
  const all = evidence.flat();
  const unsupported: string[] = [];
  const unchecked: string[] = [];
  const clientStated: string[] = [];
  const proposal: string[] = [];
  const requested: string[] = [];
  const trades: string[] = [];
  let claims = 0;
  let matched = 0;
  for (const text of texts) {
    for (const f of parseFigures(text)) {
      claims += 1;
      const v = verdict(f, all);
      if (v === "matched") matched += 1;
      else if (v === "unsupported") unsupported.push(f.text);
      else if (v === "client_stated") clientStated.push(f.text);
      else if (v === "proposal") proposal.push(f.text);
      else if (v === "requested") requested.push(f.text);
      else if (v === "trade") trades.push(f.text);
      else unchecked.push(f.text);
    }
  }
  return { claims, matched, unsupported: [...new Set(unsupported)], unchecked: [...new Set(unchecked)], clientStated: [...new Set(clientStated)], proposal: [...new Set(proposal)], requested: [...new Set(requested)], trades: [...new Set(trades)] };
}

/**
 * A draft's title as Claude wrote it: a strategy's (its headline) or a one-off draft's (draft_recommendation). The
 * legs of a decision's groups are titled by Stratovell's allocation engine, so they have none (Codex review of #188).
 */
export const claudeTitle = (d: Pick<Recommendation, "title" | "allocationLeg">): string => (d.allocationLeg ? "" : d.title);

/**
 * The texts of Claude's drafts the figure check reads: each reason, and a one-off draft's title. A strategy's title is
 * the decision's headline, which the check reads with the proposal card's texts.
 */
export const draftClaimTexts = (drafts: readonly Recommendation[]): string[] =>
  drafts.flatMap((d) => [d.rationale, d.allocationStrategy ? "" : claudeTitle(d)]);

/**
 * UI polish PR 4 (8g): each draft with the sentences of Claude's own text that hold a figure the check left unsupported
 * (`heldSentences`), so the client document can leave them out until the advisor edits them. Leg titles are
 * Stratovell's own and never held; a draft holding nothing is returned unchanged.
 */
export function withHeldSentences<D extends Recommendation>(drafts: D[], unsupported: readonly string[], clean: (s: string) => string): D[] {
  if (unsupported.length === 0) return drafts;
  return drafts.map((d) => {
    const texts = [claudeTitle(d), d.rationale ?? "", ...(d.allocationStrategy?.clientBasis ?? []).map((b) => b.supports)];
    const held = [...new Set(texts.flatMap((t) => heldSentencesOf(t, unsupported, clean, parseFigures)))];
    return held.length ? { ...d, heldSentences: held } : d;
  });
}
