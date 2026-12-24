import type { PresentedClientBrief, Recommendation } from "@/domain/types";

// UI polish PR 3 (docs/roadmap/UI_POLISH_PR3_CLIENT_PDF_LANGUAGE.md): the one client-wording rule, read only by the client
// PDF of a version approved with the `clientWording` marker. The text is what the advisor approved. This removes only
// the workflow around it: evidence references, attribution labels ("Claude suggests:"), revision clauses ("Revised
// after the advisor shared update 2") and sentences that are about the workflow itself. Figures, names and the
// advisor's own words stay exactly as approved. The advisor record keeps every word.

// An evidence reference as the register writes it (copilot/evidenceRegister): prefix.label, more labels, an optional @hash.
const REF_SOURCE = String.raw`\b(?:client|risk|capacity|account|holding|gap|conflict|exposure|restriction)\.[A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)*(?:@[0-9a-f]{4,})?`;
const ref = () => new RegExp(REF_SOURCE, "g");
// Who said it, at the start of a sentence: "Claude suggests:", "Stratovell calculated:", "Claude's view:".
const LABEL = /^(?:Claude|Stratovell)(?:['’]s)?\s+(?:suggests|suggested|recommends|recommended|calculates|calculated|notes|noted|proposes|proposed|finds|found|says|reads|reports|estimates|thinks|judges|considers|view|note|calculation|suggestion|assessment|reading|judgment|judgement)\s*:\s*/i;
// A revision clause at the start: "Revised:", "Revised after the advisor shared update 2:" (or with a comma, a
// semicolon, a dash or a spaced hyphen). Inside the clause a comma or full stop before a digit belongs to a figure
// ("USD 150,000", "1.5%"), and a hyphen inside a word ("2026-27") is not a delimiter.
const REVISION = /^Revised(?:\s+(?:after|following|for|from|on|to reflect)\b(?:[^:,;.—–\s]|[,.](?=\d)|\s(?!-\s))*)?(?:\s*[:,;—–]|\s+-(?=\s))\s*/i;
// What a sentence left after a revision clause can't stand on.
const DANGLING = /^(?:which|that|who|so|and|as|because|where|when)\b/i;
// A sentence about the workflow rather than the client's portfolio.
// The share's own phrasing only ("shared update 2", "share revision 4"): a bare "update 2026" is ordinary prose.
const WORKFLOW = /\b(?:Claude|Stratovell|Anthropic|test client|test provider|scripted|(?:share|shared)\s+(?:update|revision)s?(?:\s+\d+)?)\b/i;
// A full stop that doesn't end a sentence: an initial ("U.S."), a common abbreviation.
const ABBREVIATION = /(?:\b[A-Z]|\b(?:Inc|Corp|Co|Ltd|Plc|LLC|No|Nos|vs|approx|e\.g|i\.e|etc|St|Mr|Mrs|Ms|Dr|Jr|Sr))\.$/;

/** Bracketed text that holds only evidence references (and separators) is removed with its brackets. */
function withoutRefs(text: string): string {
  const bracketsOnlyRefs = text.replace(/\s*\(([^()]*)\)/g, (whole, inner: string) => {
    if (!new RegExp(REF_SOURCE).test(inner)) return whole;
    return inner.replace(ref(), "").replace(/\b(?:and|or|see)\b|[\s,;:]/g, "") === "" ? "" : whole;
  });
  return tidy(bracketsOnlyRefs.replace(ref(), ""));
}

function tidy(text: string): string {
  return text
    .replace(/\(\s*[,;]?\s*\)/g, "")
    .replace(/\s+([,.;:!?)])/g, "$1")
    .replace(/\(\s+/g, "(")
    .replace(/([,;])\s*([,;.])/g, "$2")
    .replace(/\s{2,}/g, " ")
    .trim();
}

/**
 * Sentences, splitting at a full stop, question or exclamation mark followed by a space, but not after an abbreviation.
 * Each sentence also lists its parts at those abbreviations ("Apple Inc." may end a sentence too), so that a label or a
 * workflow sentence after one can be removed on its own.
 */
function sentences(text: string): { whole: string; parts: string[] }[] {
  const out: { whole: string; parts: string[] }[] = [];
  let start = 0;
  let part = 0;
  let parts: string[] = [];
  const end = /[.!?]["”')]?\s+/g;
  for (let m = end.exec(text); m; m = end.exec(text)) {
    const stop = m.index + m[0].trimEnd().length;
    const piece = text.slice(part, stop).trim();
    if (piece) parts.push(piece);
    part = m.index + m[0].length;
    if (ABBREVIATION.test(text.slice(start, m.index + 1))) continue;
    out.push({ whole: text.slice(start, stop).trim(), parts });
    start = part;
    parts = [];
  }
  if (start < text.length) {
    const piece = text.slice(part).trim();
    if (piece) parts.push(piece);
    out.push({ whole: text.slice(start).trim(), parts });
  }
  return out.filter((x) => x.whole);
}

/** A first word in lower case only ("trim", not "iShares") is capitalised. */
const capitalised = (s: string) => (/^[a-z]+\b/.test(s) && !/^[a-z]+[A-Z]/.test(s) ? s[0].toUpperCase() + s.slice(1) : s);

/** Labels and a revision clause removed from the start, in any order, as often as they occur. */
function unlabelled(s: string): { text: string; revised: boolean } {
  let text = s;
  let revised = false;
  for (;;) {
    const next = text.replace(LABEL, "");
    const rev = next.replace(REVISION, "");
    if (rev !== next) revised = true;
    if (rev === text) return { text, revised };
    text = rev;
  }
}

/**
 * Approved prose as the client reads it: evidence references, attribution labels and revision clauses removed, and any
 * sentence about the workflow left out. Null when nothing is left.
 */
export function clientProse(text: string | null | undefined, held?: readonly string[]): string | null {
  if (!text || !text.trim()) return null;
  // UI polish PR 4 (8g): a sentence still holding a figure Stratovell couldn't match is left out until it is edited.
  const source = held?.length ? withoutHeld(text, held) : text;
  if (!source.trim()) return null;
  const kept: string[] = [];
  for (const { whole, parts } of sentences(withoutRefs(source))) {
    const asWhole = clientSentence(whole);
    // An abbreviation that in fact ended a sentence: a label or revision clause after it, or a workflow sentence that
    // would otherwise take the reasons before it along, is handled part by part.
    const split =
      parts.length > 1 &&
      (parts.slice(1).some((p) => LABEL.test(p) || REVISION.test(p)) || (asWhole === null && parts.some((p) => clientSentence(p) !== null)));
    if (split) kept.push(...parts.map(clientSentence).filter((p): p is string => p !== null));
    else if (asWhole !== null) kept.push(asWhole);
  }
  const out = tidy(kept.join(" "));
  return out ? out : null;
}

/** One sentence as the client reads it, or null when it is left out. */
function clientSentence(raw: string): string | null {
  const { text: s, revised } = unlabelled(raw);
  if (!s || /^[.!?]$/.test(s)) return null;
  if (revised && DANGLING.test(s)) return null;
  if (WORKFLOW.test(s)) return null;
  return capitalised(s);
}

/** A title as the client reads it: references, labels and a revision prefix removed. Never dropped. */
export function clientTitle(text: string, held?: readonly string[], fallback?: string): string {
  // PR 4 (8g): a title still holding a figure Stratovell couldn't match prints the caller's own heading instead.
  if (held?.length && fallback && withoutHeld(text, held).trim() !== text.trim()) return fallback;
  const out = capitalised(tidy(unlabelled(withoutRefs(text)).text));
  return out || text;
}

/**
 * A draft's title as Claude wrote it: a strategy's (its headline) or a one-off draft's (draft_recommendation). The legs
 * of a decision's groups are titled by Stratovell's allocation engine, so they have none (Codex review of #188).
 */
export const claudeTitle = (d: Pick<Recommendation, "title" | "allocationLeg">): string => (d.allocationLeg ? "" : d.title);

/**
 * PR 4 (8g): every client-visible text of a draft that Claude wrote: its title (as above), reason, client benefit,
 * risk or tradeoff, tax note and a strategy's client basis. Held sentences are collected from these and reported from
 * these, so a figure the check couldn't match can't reach the client through another field (Codex review of #188).
 * The implementation step prints only in the advisor record.
 */
export const claudeWords = (d: Pick<Recommendation, "title" | "allocationLeg" | "rationale" | "clientBenefit" | "riskTradeoff" | "taxNote" | "allocationStrategy">): string[] => [
  claudeTitle(d),
  d.rationale ?? "",
  d.clientBenefit ?? "",
  d.riskTradeoff ?? "",
  d.taxNote ?? "",
  ...(d.allocationStrategy?.clientBasis ?? []).map((b) => b.supports),
];

/** The heading a client document prints for a strategy whose own title holds a figure Stratovell couldn't match. */
export const HELD_STRATEGY_HEADING = "Proposed strategy";

/**
 * UI polish PR 4 (8g; docs/roadmap/UI_POLISH_PR4_DRAFT_CLAIMS.md): the sentences of Claude's text that hold a figure
 * the figure check couldn't match, exactly as written (a part of a sentence when an abbreviation in fact ended one).
 * `clean` removes untrusted workspace text before figures are read, as the check itself does.
 */
export function heldSentencesOf(text: string, unmatched: readonly string[], clean: (s: string) => string, parse: (s: string) => { text: string }[]): string[] {
  if (!text.trim() || unmatched.length === 0) return [];
  const wanted = new Set(unmatched);
  const holds = (s: string) => parse(clean(s)).some((f) => wanted.has(f.text));
  const out: string[] = [];
  for (const { whole, parts } of sentences(text)) {
    if (!holds(whole)) continue;
    const some = parts.length > 1 ? parts.filter(holds) : [];
    out.push(...(some.length ? some : [whole]));
  }
  return out;
}

/** UI polish PR 4 (8g): the held sentences still present, unedited, in a record's texts (what the advisor record lists). */
export function stillHeld(texts: readonly (string | null | undefined)[], held: readonly string[] | undefined): string[] {
  if (!held?.length) return [];
  const present = new Set(texts.flatMap((t) => (t ? sentences(t).flatMap(({ whole, parts }) => [whole, ...parts]) : [])));
  return held.filter((h) => present.has(h.trim()));
}

/** The text without the sentences (or parts) that are still exactly as held: an edited one is the advisor's wording. */
function withoutHeld(text: string, held: readonly string[]): string {
  const h = new Set(held.map((x) => x.trim()));
  const kept: string[] = [];
  for (const { whole, parts } of sentences(text)) {
    if (h.has(whole)) continue;
    kept.push(parts.length > 1 && parts.some((p) => h.has(p)) ? parts.filter((p) => !h.has(p)).join(" ") : whole);
  }
  return kept.join(" ");
}

/** The titles of trades described together, the later ones starting in lower case when they start with a verb. */
export function joinedTitles(titles: string[]): string {
  return titles.map((t, i) => (i > 0 && /^[A-Z][a-z]+\b/.test(t) ? t[0].toLowerCase() + t.slice(1) : t)).join("; ");
}

/**
 * The planned withdrawal as the version's client brief records it ("USD 150,000, within 1 year"), or null when none is
 * recorded. Read from the brief the document presents, so it says exactly what the Client Profile says.
 */
export function plannedWithdrawal(brief: PresentedClientBrief | null | undefined): string | null {
  const answer = brief?.answers.find((a) => a.question === "liquidity")?.answer;
  const m = answer?.match(/^Planned withdrawal:\s*(.+)$/);
  return m ? m[1].trim() : null;
}

/** One note, once: a planned withdrawal is a separate need, not one of the trades' cash movements. */
export const withdrawalApart = (withdrawal: string) =>
  `Your planned withdrawal (${withdrawal}) is a separate need recorded in your profile. The cash shown with each recommendation is the trades' own funding and proceeds, not that withdrawal.`;

type GroupLeg = Pick<Recommendation, "id" | "rationale" | "linked" | "allocationLeg">;

/**
 * UI polish PR 4 (8g): the legs of a trade group carry one shared reason, and the client proposal prints it once only
 * while the legs' reasons agree. When the advisor edits one leg's reason (from the group's held-sentence note, or
 * anywhere else), the group's other legs that still had the same reason get the same edit. A leg the advisor had already
 * worded differently keeps its own words. Returns the legs to update; nothing else changes.
 */
export function groupReasonEdits<T extends GroupLeg>(edited: T, recs: readonly T[]): T[] {
  const group = edited.linked?.groupId ?? edited.allocationLeg?.groupId;
  const before = recs.find((r) => r.id === edited.id);
  if (!group || !before || before.rationale === edited.rationale) return [];
  return recs
    .filter((r) => r.id !== edited.id && (r.linked?.groupId ?? r.allocationLeg?.groupId) === group && r.rationale === before.rationale)
    .map((r) => ({ ...r, rationale: edited.rationale }));
}
