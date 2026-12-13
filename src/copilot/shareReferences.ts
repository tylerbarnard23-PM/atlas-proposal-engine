// #123 (the owner's live Claude web test of 663a60d): Claude names holdings and accounts by the share's labels, alone
// ("Holding 18") or in lists ("Holdings 18 and 9", "Holdings 1, 2 and 4"). This turns them into the names in this
// workspace, in the order written, keeping every separator, punctuation mark and unrelated number. A reference that
// can't be matched safely is never guessed: it stays exactly as written and is reported, for the advisor to review.
// Browser-only: the map comes from the share's salt and this workspace; nothing here is sent anywhere.

/** The label families translated here: "Holding 3" / "Holdings 3 and 4", "Account 2" / "Accounts 2 and 5". */
const FAMILIES = ["Holding", "Account"] as const;
export type Family = (typeof FAMILIES)[number];
const LABEL = /^(Holding|Account) ([1-9]\d*)$/;

/** The share's labels for these families, by number: "Holding 3" → its investment's name. */
export type ReferenceMap = Record<Family, Map<number, string>>;

export function referenceMap(labels: readonly (readonly [string, string])[]): ReferenceMap {
  const map: ReferenceMap = { Holding: new Map(), Account: new Map() };
  for (const [label, real] of labels) {
    const m = LABEL.exec(label);
    if (m) map[m[1] as Family].set(Number(m[2]), real);
  }
  return map;
}

/** Whether a label belongs to a family translated here (the generic label replacement leaves these alone). */
export const isReferenceLabel = (label: string) => LABEL.test(label);

// A reference phrase, read as one unit (Codex's re-review of a95512b): a family word in any case ("Holding",
// "holdings", "Accounts"…), then everything that could still belong to it: numbers, including decimals, thousands groups
// and percentages ("1.5", "1,002", "4%"), joined by any separator ("," "/" "&" "+" "-" "–" "—", or "and", "or",
// "to", "through", "thru"). Taken whole (an atomic lookahead, so a shorter match is never tried), it is either a clear
// list, translated entirely, or ambiguous, kept exactly as written and reported. A reference is never part-translated.
// A number may carry a marker ("#2", "No. 2", "number 2"; finding 1 on ef52acc): "Holding #2" is the label "Holding 2".
// Written compactly ("Holding#2", "Holdings#1-#4"; the re-review of 06b9e91), a "#" may follow the word directly.
const MARK = String.raw`(?:#\s*|no\.\s*|number\s+)`;
const NUMBER = String.raw`${MARK}?\d+(?:[.,]\d+)*%?`;
const JOIN = String.raw`(?:\s*[,/&+\-–—]\s*|\s*,?\s+(?:and|or|to|through|thru)\s+)`;
const PHRASE = new RegExp(String.raw`(?<![\w])(holdings?|accounts?)(?=((?:\s+|(?=#))${NUMBER}(?:${JOIN}${NUMBER})*))\2`, "gi");
// The only clear forms: one label number for the singular word; for the plural word, "N", "N, M", "N and M",
// "N, M and K" (with or without a serial comma; "or" and "&" as well). Anything else in the phrase is ambiguous.
const LABEL_NUMBER = `${MARK}?[1-9]\\d*`;
const ONE = new RegExp(`^${LABEL_NUMBER}$`, "i");
const LIST = new RegExp(`^${LABEL_NUMBER}(?:,\\s+${LABEL_NUMBER})*(?:,?\\s+(?:and|or|&)\\s+${LABEL_NUMBER})?$`, "i");
/** A label number without its marker. */
const MARKED = new RegExp(`${MARK}?(\\d+)`, "gi");
const unmark = (s: string) => s.replace(new RegExp(`${MARK}(?=\\d)`, "gi"), "");

interface Phrase {
  /** The phrase exactly as written, e.g. "Holdings 1, 2 and 4" or "Holdings 1 to 3". */
  whole: string;
  /** Its translation, or null when it is ambiguous (kept as written and reported). */
  translated: string | null;
}

function readPhrase(word: string, tail: string, next: string, map: ReferenceMap | null): Phrase {
  const whole = word + tail;
  const family = (word[0].toUpperCase() + word.slice(1).toLowerCase()).replace(/s$/, "") as Family;
  const plural = /s$/i.test(word);
  const written = tail.trimStart();
  // Labels are shared capitalised ("Holding 3"); any other casing ("holding 3 positions") may be ordinary prose.
  const asShared = word === family || word === `${family}s`;
  // A letter or digit straight after ("Holding 12abc") means the phrase isn't a label either.
  const clear = asShared && !/^[\w]/.test(next) && (plural ? LIST : ONE).test(written);
  if (!clear || !map) return { whole, translated: null };
  const names = map[family];
  const numbers = written.match(/\d+/g)!.map(Number);
  if (numbers.some((n) => !names.has(n))) return { whole, translated: null };
  // The names in the order written, each separator kept as it was (a marker such as "#" goes with its number).
  return { whole, translated: written.replace(MARKED, (_m, n: string) => names.get(Number(n))!) };
}

export interface TranslatedText {
  text: string;
  /** References that couldn't be matched safely, each as the complete phrase written (left in the text). */
  ambiguous: string[];
}

/** Translates the share's holding and account references in a text; ambiguous ones are left whole and reported. */
export function translateReferences(text: string, map: ReferenceMap): TranslatedText {
  const ambiguous: string[] = [];
  const out = text.replace(PHRASE, (whole: string, word: string, tail: string, offset: number, all: string) => {
    const p = readPhrase(word, tail, all.charAt(offset + whole.length), map);
    if (p.translated === null) {
      ambiguous.push(p.whole);
      return whole;
    }
    return p.translated;
  });
  return { text: out, ambiguous };
}

/**
 * The share references still in an action's text, for the advisor (Recommendations): any "Holding(s) N" or
 * "Account(s) N" left by a Use in Claude draft. Read only; the action's text and any approved version are unchanged.
 */
export function unresolvedReferences(text: string): string[] {
  // The same phrases, read the same way, as review reports them: complete, exactly as written.
  return [...text.matchAll(PHRASE)].map((m) => m[0]);
}

/** The share references left in an action returned through Use in Claude (or its test client); none for other actions. */
export function actionShareReferences(r: { title: string; rationale: string; origin?: { kind: string; source?: string } }): string[] {
  const o = r.origin;
  if (!(o?.kind === "connector" || (o?.kind === "example" && o.source === "test_client"))) return [];
  return [...new Set([...unresolvedReferences(r.title), ...unresolvedReferences(r.rationale)])];
}

/**
 * The one warning shown for unresolved references, identical on Stratovell AI's review and on Recommendations: each
 * complete phrase as written, and what to do about it.
 */
export function referenceWarning(refs: readonly string[]): { lead: string; detail: string } {
  const quoted = refs.map((x) => `\u201c${x}\u201d`).join(", ");
  const one = refs.length === 1;
  return {
    lead: "Check before approving:",
    detail: `${quoted} ${one ? "names a holding or account" : "name holdings or accounts"} by the Claude share's labels in a way Stratovell couldn't match safely, so ${one ? "it is" : "they are"} left exactly as written. Edit the action's text on the Proposal screen to name ${one ? "it" : "them"} before ${one ? "it reaches" : "they reach"} the proposal.`,
  };
}

// Advisor UX phase 1: which share labels a question names, for the answer card only. Wider than translation: a range
// ("Holdings 1–4", "Holdings 1 to 4", "Holdings 1 through 4") selects every label in it, since the card only shows the
// rows to answer. The text itself is still translated (or left as written) exactly as above.
// Codex's review of 54743d3 (finding 1): every reference phrase counts, in any case, and one that can't be read whole
// (a decimal, a percentage, a reversed or oversized range, a letter straight after) is reported as unclear rather than
// skipped, so the card asks for clarification instead of falling back to everything in scope.
const RANGE = /^([1-9]\d*)\s*(?:[-–—]|\s(?:to|through|thru)\s)\s*([1-9]\d*)$/i;
const MAX_RANGE = 200;

// Numbered references that aren't share labels: a "#N" on its own or after any word ("#3", "Stock#3"), or a position,
// asset, security, lot or investment by number, compact or not ("position#3", "lot 2"). Nothing was shared under those
// numbers, so they can't be resolved.
const OTHER_NUMBERED = new RegExp(String.raw`(?<![\w#])(?:positions?|assets?|securit(?:y|ies)|lots?|investments?)(?:\s+${MARK}?|\s*#\s*)\d+(?:\s*[-–—]\s*\d+)?|(?<!#)#\s*\d+`, "gi");

/** One reference phrase in a question, as written. */
export interface QuestionReference {
  /** The phrase exactly as written, e.g. "Holdings 2 and 99". */
  written: string;
  family: Family;
  /** The label numbers it names, in the order written (ranges expanded). */
  numbers: number[];
  /** Whether it could be read whole; an unclear phrase names nothing for certain. */
  clear: boolean;
}

/** Every holding or account reference phrase in a question, in the order written. */
export function questionReferences(text: string): QuestionReference[] {
  return questionReferenceSpans(text).map(({ at: _at, end: _end, ...r }) => (void _at, void _end, r));
}

/** The same phrases, with where each is written (from `at` up to `end`), so the words between them can be read. */
export function questionReferenceSpans(text: string): (QuestionReference & { at: number; end: number })[] {
  const out: (QuestionReference & { at: number; end: number })[] = [];
  const taken: [number, number][] = [];
  for (const m of text.matchAll(PHRASE)) {
    taken.push([m.index ?? 0, (m.index ?? 0) + m[0].length]);
    const word = m[1];
    const family = (word[0].toUpperCase() + word.slice(1).toLowerCase()).replace(/s$/, "") as Family;
    const written = m[2].trim();
    const next = text.charAt((m.index ?? 0) + m[0].length);
    let clear = !/^[\w]/.test(next) && !/[.%]/.test(unmark(written));
    const numbers: number[] = [];
    // Split the list on its separators; each part is one label or one range.
    for (const part of unmark(written).split(/\s*,\s*|\s*,?\s+(?:and|or|&)\s+|\s*[&+/]\s*/i)) {
      if (!part) continue;
      const r = RANGE.exec(part);
      if (r) {
        const [lo, hi] = [Number(r[1]), Number(r[2])];
        if (hi < lo || hi - lo > MAX_RANGE) clear = false;
        else for (let n = lo; n <= hi; n++) numbers.push(n);
      } else if (/^[1-9]\d*$/.test(part)) numbers.push(Number(part));
      else clear = false;
    }
    if (numbers.length === 0) clear = false;
    out.push({ written: m[0], family, numbers: [...new Set(numbers)], clear, at: m.index ?? 0, end: (m.index ?? 0) + m[0].length });
  }
  // Finding 1 on ef52acc: any other numbered reference ("#3", "position 3", "lot 2", "security #4") can't be matched to
  // what was shared, so it is reported as unclear rather than read as a question that names nothing.
  for (const m of text.matchAll(OTHER_NUMBERED)) {
    const at = m.index ?? 0;
    if (taken.some(([a, b]) => at >= a && at < b)) continue;
    out.push({ written: m[0].trim(), family: "Holding", numbers: [], clear: false, at, end: at + m[0].trim().length });
  }
  return out.sort((a, b) => a.at - b.at);
}

