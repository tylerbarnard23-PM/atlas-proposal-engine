// #123 (the owner's live Claude web test of 663a60d): Claude names holdings and accounts by the share's labels, alone
// ("Holding 18") or in lists ("Holdings 18 and 9", "Holdings 1, 2 and 4"). This turns them into the names in this
// workspace, in the order written, keeping every separator, punctuation mark and unrelated number. A reference that
// can't be matched safely is never guessed: it stays exactly as written and is reported, for the advisor to review.
// Browser-only: the map comes from the share's salt and this workspace; nothing here is sent anywhere.

/** The label families translated here: "Holding 3" / "Holdings 3 and 4", "Account 2" / "Accounts 2 and 5". */
const FAMILIES = ["Holding", "Account"] as const;
type Family = (typeof FAMILIES)[number];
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

// A plural family word, in any case, then a list: N, then ", N" any number of times, then an optional final "and N",
// "or N" or "& N" (with or without a serial comma); or a singular word and one number ("Holding 18, 25% of…" names one
// holding). Word boundaries on both sides.
const N = "\\d+";
const LIST = new RegExp(`(?<![\\w])(?:(holdings|accounts)\\s+(${N}(?:\\s*,\\s*${N})*(?:,?\\s+(?:and|or|&)\\s+${N})?)|(holding|account)\\s+(${N}))(?![\\w])`, "gi");
// What makes the last number ambiguous when it follows directly: a decimal, a thousands group, a percentage, or a
// range ("1–3", "1 to 3", "1 through 3").
const CONTINUES = /^(?:[.,]\d[\d.,]*%?|\s*%|\s*[-–—]\s*\d+|\s+(?:to|through|thru)\s+\d+)/i;

export interface TranslatedText {
  text: string;
  /** References that couldn't be matched safely, exactly as written (left in the text). */
  ambiguous: string[];
}

/** Translates the share's holding and account references in a text; ambiguous ones are left and reported. */
export function translateReferences(text: string, map: ReferenceMap): TranslatedText {
  const ambiguous: string[] = [];
  const out = text.replace(LIST, (whole: string, plural: string | undefined, list: string | undefined, singular: string | undefined, one: string | undefined, offset: number, all: string) => {
    const word = (plural ?? singular)!;
    const family = (word[0].toUpperCase() + word.slice(1).toLowerCase()).replace(/s$/, "") as Family;
    const names = map[family];
    const written = (list ?? one)!;
    const numbers = written.match(/\d+/g)!.map(Number);
    // A number this share doesn't hold, or a reference that runs on into a decimal, thousands group, percentage or
    // range, is ambiguous: left as written and reported with what follows it.
    const after = CONTINUES.exec(all.slice(offset + whole.length));
    // Labels are shared capitalised ("Holding 3"); any other casing ("holding 3 positions") may be ordinary prose.
    const asShared = word === family || word === `${family}s`;
    if (after || !asShared || numbers.some((n) => !names.has(n))) {
      ambiguous.push(whole + (after?.[0] ?? ""));
      return whole;
    }
    // The names in the order written, each separator kept as it was.
    return written.replace(/\d+/g, (n) => names.get(Number(n))!);
  });
  return { text: out, ambiguous };
}

/**
 * The share references still in an action's text, for the advisor (Recommendations): any "Holding(s) N" or
 * "Account(s) N" left by a Use in Claude draft. Read only; the action's text and any approved version are unchanged.
 */
export function unresolvedReferences(text: string): string[] {
  const found: string[] = [];
  for (const m of text.matchAll(LIST)) found.push(m[0]);
  return found;
}

/** The share references left in an action returned through Use in Claude (or its test client); none for other actions. */
export function actionShareReferences(r: { title: string; rationale: string; origin?: { kind: string; source?: string } }): string[] {
  const o = r.origin;
  if (!(o?.kind === "connector" || (o?.kind === "example" && o.source === "test_client"))) return [];
  return [...new Set([...unresolvedReferences(r.title), ...unresolvedReferences(r.rationale)])];
}
