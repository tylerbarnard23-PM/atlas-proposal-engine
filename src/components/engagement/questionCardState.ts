import type { Account, ClientProfile, Holding } from "@/domain/types";
import { describeAnswer, questionLabel } from "@/engines/clientDiscovery";
import { TAX_TREATMENT_LABEL, costBasisStatus, taxTreatmentStatus } from "@/engines/taxFacts";
import { formatCurrencyCode } from "@/utils/formatting";
import type { QuestionField } from "@/copilot/tools";
import type { ShareStatusView } from "@/components/connector/shareStatus";
import { briefField } from "@/copilot/questionFields";

// Task 6: the question card's state and what it says is on record. Pure: the card renders these, and the share's own
// confirmed status (shareStatus, Task 5) is the only source for whether the answer was shared.

export type QuestionCardState = "open" | "sending" | "failed" | "saved" | "retrieved" | "changed" | "unchecked" | "ended";

/**
 * Where the answer stands. Until an update after the revision Claude asked about is saved, the question is open: an
 * answer typed here changes the engagement, which is the answer waiting to be shared, not a change since sharing.
 * After it, the share's status says whether Claude has it, and whether anything changed since.
 */
export function questionCardState(status: ShareStatusView, askedRevision: number): QuestionCardState {
  if (status.state === "sending") return "sending";
  if (status.state === "failed") return "failed";
  if (status.state === "expired") return "ended";
  if (status.state === "unchecked") return "unchecked";
  if ((status.revision ?? 0) <= askedRevision) return "open";
  if (status.state === "changed") return "changed";
  if (status.state === "saved") return "saved";
  return "retrieved";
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
    if (briefField(f)) out.push({ field: f, label: questionLabel(f), value: describeAnswer(ws.client, f) ?? NOT_RECORDED });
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

/** Whether every field the question needs has an answer on record (Unknown counts where it is allowed). */
export const allRecorded = (answers: RecordedAnswer[]) => answers.length > 0 && answers.every((a) => a.value !== NOT_RECORDED);
