import type { Account, ClientProfile, Holding } from "@/domain/types";
import { answerValue, concentrationWords, describeAnswer, questionLabel, questionStatus } from "@/engines/clientDiscovery";
import { TAX_TREATMENT_LABEL, costBasisStatus, taxTreatmentStatus } from "@/engines/taxFacts";
import { formatCurrencyCode } from "@/utils/formatting";
import { maskId, type ConnectorInputs } from "@/copilot/connectorInputs";
import { briefField } from "@/copilot/questionFields";
import type { QuestionField } from "@/copilot/tools";

// The review of 47512c3: what a shared copy says in answer to Claude's question, read from the copy itself (what the
// advisor authorized and the server acknowledged), never from the workspace as it is now. Pure.
//
// - A brief answer counts only when the copy carries it reviewed: the share withholds every other answer from Claude.
// - Tax treatment and cost basis are read from the copy's own account and holding, found by their share-scoped IDs.
// - A security named by its share label ("Holding 2") reads as its name, through the holding's share-scoped ID. When no
//   holding here has that ID any more, the label is kept and says so: the earlier name can't be reconstructed.

/** The parts of a shared copy an answer can be in: kept as a receipt, and compared with the copy built now. */
export interface PayloadParts {
  client: ClientProfile;
  accounts: Pick<Account, "id" | "name" | "taxTreatment">[];
  holdings: Pick<Holding, "id" | "assetName" | "currency" | "costBasis" | "costBasisUnknown">[];
}

export function payloadParts(inputs: ConnectorInputs): PayloadParts {
  return {
    client: inputs.client,
    accounts: inputs.accounts.map((a) => ({ id: a.id, name: a.name, ...(a.taxTreatment ? { taxTreatment: a.taxTreatment } : {}) })),
    holdings: inputs.holdings.map((h) => ({
      id: h.id,
      assetName: h.assetName,
      currency: h.currency,
      ...(h.costBasis != null ? { costBasis: h.costBasis } : {}),
      ...(h.costBasisUnknown ? { costBasisUnknown: h.costBasisUnknown } : {}),
    })),
  };
}

export interface PayloadAnswer {
  field: QuestionField;
  /** The question, or the account or holding the fact belongs to (its name here). */
  label: string;
  /** What the copy carries, in the words the card uses; null when the copy doesn't carry an answer. */
  value: string | null;
}

/**
 * The copy's answer to each field the question needs, for the accounts and holdings the question is about (`rows`).
 * `names` are the workspace's holdings, used only to read a share label back as a name.
 */
export function payloadAnswers(parts: PayloadParts, salt: string, fields: QuestionField[], rows: { accounts: Account[]; holdings: Holding[] }, names: { holdings: Holding[] }): PayloadAnswer[] {
  const byMask = new Map(names.holdings.map((h) => [maskId(salt, "h", h.id), h.assetName]));
  const labelName = new Map(parts.holdings.map((h) => [h.assetName, byMask.get(h.id) ?? null]));
  const nameOf = (entry: string) => {
    if (!labelName.has(entry)) return entry;
    return labelName.get(entry) ?? `${entry} (no longer in this workspace)`;
  };
  const accountIn = new Map(parts.accounts.map((a) => [a.id, a]));
  const holdingIn = new Map(parts.holdings.map((h) => [h.id, h]));
  const out: PayloadAnswer[] = [];
  for (const f of fields) {
    if (briefField(f)) {
      if (questionStatus(parts.client, f) !== "reviewed") out.push({ field: f, label: questionLabel(f), value: null });
      else if (f === "securitiesToRetain" || f === "restrictedInvestments") {
        const list = (answerValue(parts.client, f)?.securities ?? []).map(nameOf);
        out.push({ field: f, label: questionLabel(f), value: list.length ? list.join(", ") : "None" });
      } else if (f === "concentrations") {
        // Each position by name: a held one is shared under its holding's label, read back here.
        const v = answerValue(parts.client, f);
        out.push({ field: f, label: questionLabel(f), value: v ? concentrationWords(v, nameOf) : null });
      } else {
        // An answer with a part still missing ("[currency not recorded]") isn't an answer to the question.
        const v = describeAnswer(parts.client, f);
        out.push({ field: f, label: questionLabel(f), value: v && !/not recorded/.test(v) ? v : null });
      }
    } else if (f === "account_tax_treatment")
      for (const a of rows.accounts) {
        const shared = accountIn.get(maskId(salt, "acc", a.id));
        const t = shared ? taxTreatmentStatus(shared) : null;
        out.push({ field: f, label: a.name, value: t?.status === "recorded" ? TAX_TREATMENT_LABEL[t.value!] : t?.status === "unknown" ? "Unknown" : null });
      }
    else
      for (const h of rows.holdings) {
        const shared = holdingIn.get(maskId(salt, "h", h.id));
        const c = shared ? costBasisStatus(shared) : null;
        out.push({ field: f, label: h.assetName, value: c?.status === "recorded" ? formatCurrencyCode(c.amount!, c.currency) : c?.status === "unknown" ? "Unknown" : null });
      }
  }
  return out;
}

/** Whether the copy carries an answer for every field (Unknown counts where it is allowed). */
export const carriesAll = (answers: PayloadAnswer[]) => answers.length > 0 && answers.every((a) => a.value !== null);

/** The answers that read differently in two copies, by position (both built for the same fields and rows). */
export const answersDiffer = (a: PayloadAnswer[], b: PayloadAnswer[]) => a.length !== b.length || a.some((x, i) => x.value !== b[i].value || x.label !== b[i].label);
