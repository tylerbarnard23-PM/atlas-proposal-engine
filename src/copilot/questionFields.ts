import type { DiscoveryQuestionId } from "@/domain/types";
import { questionFactKinds } from "./questionFacts";
import type { QuestionField } from "./tools";

// Task 6: which recorded fields an answer to Claude's question goes in, so the question card opens those editors (the
// same fields Client objectives and Accounts & Assets use). The fields Claude names (question.fields) come first; a
// question without them is read from its wording. Nothing is guessed when the wording names no recorded field: the
// card then links to Client objectives. This reads and decides nothing about the answer itself.

/** The order the card shows fields in: the client brief as Client objectives lists it, then the account and holding facts. */
export const FIELD_ORDER: QuestionField[] = [
  "objectives",
  "timeHorizon",
  "liquidity",
  "income",
  "lossWillingness",
  "lossAbility",
  "taxSensitivity",
  "concentrations",
  "securitiesToRetain",
  "restrictedInvestments",
  "otherConstraints",
  "account_tax_treatment",
  "cost_basis",
];

// The wording that names a client-brief answer. Kept narrow: a question that matches none of these opens no editor.
const BRIEF_WORDS: [DiscoveryQuestionId, RegExp][] = [
  ["objectives", /\b(?:objectives?|goals?|priorit(?:y|ies|ise|ize)|growth or preservation|preservation or growth)\b/i],
  ["timeHorizon", /\b(?:time horizon|horizon|retire(?:s|d|ment)?|how many years)\b/i],
  ["liquidity", /\b(?:withdraw(?:s|al|als|ing)?|draw(?:ing)? down|liquidity|cash needs?|need the money|lump sum|planned (?:expense|purchase)s?)\b/i],
  ["income", /\b(?:income (?:need|needs|requirement)s?|regular income|monthly income)\b/i],
  ["lossWillingness", /\b(?:risk tolerance|willing(?:ness)? to (?:accept|take)|losses? (?:they|the client) would accept)\b/i],
  ["lossAbility", /\b(?:ability to absorb|absorb (?:a |the )?(?:loss|losses|decline))\b/i],
  ["taxSensitivity", /\b(?:tax sensitiv(?:e|ity)|how much (?:do )?taxes matter)\b/i],
  ["concentrations", /\bconcentrat(?:ed|ion|ions)\b/i],
  ["securitiesToRetain", /\b(?:keep|kept|retain(?:s|ed|ing)?|hold on to|must not be sold|inherited|sentimental)\b/i],
  ["restrictedInvestments", /\b(?:won['’]?t hold|will not hold|restrict(?:ed|ion|ions)?|exclude[sd]?|avoid(?:s|ed)?|not invest in)\b/i],
  ["otherConstraints", /\b(?:constraints?|lock-?ups?|trading windows?|ESG)\b/i],
];

const ORDER = new Map(FIELD_ORDER.map((f, i) => [f, i]));
const ordered = (fields: Iterable<QuestionField>) => [...new Set(fields)].sort((a, b) => ORDER.get(a)! - ORDER.get(b)!);

/** The fields an answer to this question is recorded in: those Claude named, else those its wording names. */
export function questionFields(question: { text: string; fields?: QuestionField[] }): QuestionField[] {
  if (question.fields?.length) return ordered(question.fields.filter((f) => ORDER.has(f)));
  const out: QuestionField[] = [...questionFactKinds(question.text)];
  for (const [id, re] of BRIEF_WORDS) if (re.test(question.text)) out.push(id);
  return ordered(out);
}

/** Unknown is an answer only where the record already allows it: an account's tax treatment and a holding's cost basis. */
export const unknownAllowed = (field: QuestionField) => field === "account_tax_treatment" || field === "cost_basis";

/** A field that is a client-brief answer (Client objectives), not a fact on an account or holding. */
export const briefField = (field: QuestionField): field is DiscoveryQuestionId => field !== "account_tax_treatment" && field !== "cost_basis";
