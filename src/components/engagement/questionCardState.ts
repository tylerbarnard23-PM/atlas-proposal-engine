import type { Account, ClientProfile, DiscoveryQuestionId, Holding } from "@/domain/types";
import { answerValue, concentrationWords, describeAnswer, questionLabel } from "@/engines/clientDiscovery";
import { TAX_TREATMENT_LABEL, costBasisStatus, taxTreatmentStatus } from "@/engines/taxFacts";
import { formatCurrencyCode } from "@/utils/formatting";
import type { QuestionField } from "@/copilot/tools";
import type { ShareStatusView } from "@/components/connector/shareStatus";
import { briefField } from "@/copilot/questionFields";
import { answersDiffer, carriesAll, type PayloadAnswer } from "./payloadAnswers";

// Task 6: the question card's state and what it says is on record. Pure: the card renders these, and the share's own
// confirmed status (shareStatus, Task 5) is the only source for whether the answer was shared.

export type QuestionCardState = "open" | "sending" | "failed" | "saved" | "retrieved" | "changed" | "unconfirmed" | "not_included" | "unchecked" | "ended";

/**
 * The review of 47512c3: what this browser can show about the confirmed revision's content.
 * - "none": no receipt matching the server's hash for it (another browser shared it, or no acknowledgement reached here).
 * - "lacks": its receipt doesn't carry an answer to every field.
 * - "same": it carries the answer Claude already had when it asked, and wasn't shared from the question card, so it
 *   doesn't answer the question (an unrelated update, or one from another tab or the share control).
 * - "unproven": it carries an answer, wasn't shared from the card, and this browser has no record of what Claude had
 *   when it asked, so it can't tell whether the answer is new.
 * - "has": the answer was shared: from the card (sharing there is the confirmation), or changed since the question;
 *   `changed` when the copy built now answers differently, `retrieved` when the server recorded Claude reading it.
 */
export type ReceiptEvidence = { kind: "none" } | { kind: "lacks" } | { kind: "same" } | { kind: "unproven" } | { kind: "has"; changed: boolean; retrieved: boolean };

/** One revision's receipt, read for the question: its answers, and the question it was shared to answer, if any. */
export interface RevisionAnswers {
  revision: number;
  answers?: number;
  got: PayloadAnswer[];
}

export function answerEvidence(o: { fields: QuestionField[]; askedRevision: number; revision: number; receipts: RevisionAnswers[]; now: PayloadAnswer[]; retrieved: boolean }): ReceiptEvidence {
  const at = (n: number) => o.receipts.find((r) => r.revision === n) ?? null;
  const cur = at(o.revision);
  if (!cur) return { kind: "none" };
  if (o.fields.length > 0 && !carriesAll(cur.got)) return { kind: "lacks" };
  const asked = at(o.askedRevision);
  // The answer was shared at some revision since the question that carries what this one carries: from the card, or
  // changed from what Claude had when it asked.
  const answeredBy = (r: RevisionAnswers) =>
    r.revision > o.askedRevision && r.revision <= o.revision && carriesAll(r.got) && !answersDiffer(r.got, cur.got) && (r.answers === o.askedRevision || (!!asked && answersDiffer(r.got, asked.got)));
  if (o.fields.length === 0 ? cur.answers === o.askedRevision || o.receipts.some(answeredBy) : o.receipts.some(answeredBy))
    return { kind: "has", changed: o.fields.length > 0 && answersDiffer(cur.got, o.now), retrieved: o.retrieved };
  return asked ? { kind: "same" } : { kind: "unproven" };
}

/**
 * Where the answer stands. Until an update after the revision Claude asked about is saved, the question is open: an
 * answer typed here changes the engagement, which is the answer waiting to be shared, not a change since sharing.
 * After it, only the confirmed revision's own content says whether it carried the answer: a newer revision alone
 * proves nothing (an unrelated update, or one from another tab, can follow the question).
 */
export function questionCardState(status: ShareStatusView, askedRevision: number, evidence: ReceiptEvidence): QuestionCardState {
  if (status.state === "sending") return "sending";
  if (status.state === "failed") return "failed";
  if (status.state === "expired") return "ended";
  if (status.state === "unchecked") return "unchecked";
  if ((status.revision ?? 0) <= askedRevision) return "open";
  if (evidence.kind === "none" || evidence.kind === "unproven") return "unconfirmed";
  if (evidence.kind === "lacks" || evidence.kind === "same") return "not_included";
  if (evidence.changed) return "changed";
  return evidence.retrieved ? "retrieved" : "saved";
}

export interface RecordedAnswer {
  field: QuestionField;
  /** The question, or the account or holding the fact belongs to. */
  label: string;
  value: string;
}

const NOT_RECORDED = "Not recorded";

/** What is on record now for the question's fields, in the words Stratovell uses elsewhere. */
export function answerSummary(ws: { client: ClientProfile }, fields: QuestionField[], rows: { accounts: Account[]; holdings: Holding[] }): RecordedAnswer[] {
  const out: RecordedAnswer[] = [];
  for (const f of fields) {
    if (briefField(f)) out.push({ field: f, label: questionLabel(f), value: briefWords(ws.client, f) ?? NOT_RECORDED });
    else if (f === "account_tax_treatment")
      for (const a of rows.accounts) {
        const t = taxTreatmentStatus(a);
        out.push({ field: f, label: a.name, value: t.status === "recorded" ? TAX_TREATMENT_LABEL[t.value!] : t.status === "unknown" ? "Unknown" : NOT_RECORDED });
      }
    else
      for (const h of rows.holdings) {
        const c = costBasisStatus(h);
        out.push({ field: f, label: h.assetName, value: c.status === "recorded" ? formatCurrencyCode(c.amount!, c.currency) : c.status === "unknown" ? "Unknown" : NOT_RECORDED });
      }
  }
  return out;
}

/** A brief answer in the card's words: a concentration position by position, any other as the brief describes it. */
function briefWords(c: ClientProfile, f: DiscoveryQuestionId): string | null {
  if (f !== "concentrations") return describeAnswer(c, f);
  const v = answerValue(c, "concentrations");
  return v ? concentrationWords(v) : null;
}

const norm = (s: string) => s.trim().toLowerCase();
/**
 * Final usability task 1: the retain picker's chips, one per investment name. A chip is on when the recorded list names
 * the investment or its identifier, case-insensitively (the engines' rule for retained securities; a concentration's
 * Keep records its ticker). `toggled` is the list after a press: every entry naming it removed, or its name added.
 */
export function retainChoices(holdings: Pick<Holding, "assetName" | "identifier">[], securities: string[] | null): { name: string; on: boolean; toggled: string[] }[] {
  const list = securities ?? [];
  return [...new Set(holdings.map((h) => h.assetName))].map((name) => {
    const ids = holdings.filter((h) => h.assetName === name && h.identifier?.value).map((h) => h.identifier!.value);
    const aliases = new Set([name, ...ids].map(norm).filter(Boolean));
    const on = list.some((x) => aliases.has(norm(x)));
    return { name, on, toggled: on ? list.filter((x) => !aliases.has(norm(x))) : [...list, name] };
  });
}

/** Whether every field the question needs has an answer on record (Unknown counts where it is allowed). */
export const allRecorded = (answers: RecordedAnswer[]) => answers.length > 0 && answers.every((a) => a.value !== NOT_RECORDED);
