import type { SecurityClassification } from "@/domain/classification";
import type { Account, ClientProfile, Holding, PdfDocumentType, PdfGenerationJob, ProposalSection, Recommendation, ValuationSource } from "@/domain/types";
import { recordForHolding, usableRecords } from "./securityClassification";
import { hasCostBasisQuestion, taxTreatmentStatus, unrealizedGainLoss } from "./taxFacts";
import { resolveValuation } from "./valuationEngine";

// Task 7b: the one reader of the PDF history. A new entry records which document it is (the server confirms it); an
// entry recorded before document types is read from Stratovell's own saved-file scheme (snapshotFileName), and anything
// else is unknown. Only a succeeded final client proposal of a version counts as issued: a failed, running or draft job,
// the advisor record and an unknown document never do.

export type DocumentKind = PdfDocumentType | "unknown";

export function documentTypeOf(j: Pick<PdfGenerationJob, "documentType" | "filename">): DocumentKind {
  if (j.documentType) return j.documentType;
  const name = j.filename ?? "";
  if (/_Advisor_Record_v\d+_/.test(name)) return "advisor_record";
  if (/_Wealth_Proposal_v\d+_/.test(name)) return "client_proposal";
  return "unknown";
}

const done = (j: PdfGenerationJob) => j.completedAt ?? j.startedAt;
const newest = (jobs: PdfGenerationJob[], at: (j: PdfGenerationJob) => string) => jobs.reduce<PdfGenerationJob | null>((a, j) => (!a || at(j) > at(a) ? j : a), null);

/** The version's issued client proposal (the newest), or null. */
export function issuedClientProposal(history: PdfGenerationJob[], snapshotId: string): PdfGenerationJob | null {
  return newest(history.filter((j) => j.snapshotId === snapshotId && j.variant === "final" && j.status === "succeeded" && documentTypeOf(j) === "client_proposal"), done);
}

/** The newest attempt at the version's final client proposal, whatever its outcome, or null. */
export function lastClientProposalAttempt(history: PdfGenerationJob[], snapshotId: string): PdfGenerationJob | null {
  return newest(history.filter((j) => j.snapshotId === snapshotId && j.variant === "final" && documentTypeOf(j) === "client_proposal"), (j) => j.startedAt);
}

export type IssueState =
  | { kind: "not_issued" }
  | { kind: "failed"; reason: string; at: string }
  | { kind: "issued"; at: string; lastFailed?: string };

/** A version's client proposal: issued (an earlier issue stands even if a later reprint failed), not yet, or failed. */
export function issueState(history: PdfGenerationJob[], snapshotId: string): IssueState {
  const issued = issuedClientProposal(history, snapshotId);
  const last = lastClientProposalAttempt(history, snapshotId);
  const failed = last?.status === "failed" ? last : null;
  if (issued) {
    return failed && failed.startedAt > issued.startedAt ? { kind: "issued", at: done(issued), lastFailed: failed.errorMessage ?? "No reason was recorded." } : { kind: "issued", at: done(issued) };
  }
  if (failed) return { kind: "failed", reason: failed.errorMessage ?? "No reason was recorded.", at: done(failed) };
  return { kind: "not_issued" };
}

/** How a history entry is listed: by its type and outcome. Only a succeeded final client proposal reads "issued". */
export function documentLabel(j: PdfGenerationJob): { text: string; tone: "positive" | "negative" | "neutral" } {
  const kind = documentTypeOf(j);
  // A draft is a watermarked copy whatever its file name, and never issued.
  if (j.variant === "draft") return j.status === "failed" ? { text: `Draft copy failed: ${j.errorMessage ?? "no reason recorded"}`, tone: "negative" } : { text: "Watermarked draft copy", tone: "neutral" };
  if (kind === "unknown") return { text: "Document of unknown type (not counted as issued)", tone: "neutral" };
  const name = kind === "client_proposal" ? "Client proposal" : "Advisor record";
  if (j.status === "failed") return { text: `${name} failed: ${j.errorMessage ?? "no reason recorded"}`, tone: "negative" };
  if (j.status !== "succeeded") return { text: `${name} in progress`, tone: "neutral" };
  return kind === "client_proposal" ? { text: "Client proposal issued", tone: "positive" } : { text: "Advisor record downloaded", tone: "neutral" };
}

// ---------------------------------------------------------------------------------------------------------------------
// FROZEN WITH `applicable-v1`. A version approved with that marker reprints by these rules, the joins below and the
// concise print styles (pdfStyles.ts, conciseClientPrintCss), so any change to what they print needs a new marker value
// (`applicable-v2`) and this code kept for v1. tests/pdf/conciseClientPdf.test.ts pins v1 with golden hashes.
// Final review F4: the v1 predicates below also call live engines that are NOT frozen with them:
//   - taxFacts.ts: taxTreatmentStatus, unrealizedGainLoss (which calls resolveValuation), hasCostBasisQuestion;
//   - valuationEngine.ts: resolveValuation;
//   - securityClassification.ts: recordForHolding (and through it classificationFor, classificationKey and
//     normalClassificationKey, the one key rule) and usableRecords (the record shape check, shared with the final-PDF
//     route, the Copilot request and the connector's share upload);
//   - and their callers' inputs: the proposed holdings come from the shared evaluator (applyRecommendationsToProposed,
//     in the PDF template and on Deliver › Contents), and the holdings from normalizeHoldings.
// Only the issuer-country basis is a frozen copy (v1IssuerCountryStated). A behaviour change to any of these changes how
// a v1 version reprints, so it needs `applicable-v2` (this code kept for v1) or a frozen copy of the old rule here.
// Final usability task 8 (docs/roadmap/FINAL_USABILITY.md): which topics a concise client PDF prints. Each predicate
// reads only what is recorded, through the shared engines, and returns true (the topic applies and is printed) unless
// recorded evidence shows it doesn't: an unknown always keeps it. The advisor record never uses them.
// ---------------------------------------------------------------------------------------------------------------------

export interface ClientTopics {
  crossBorder: boolean;
  manualValues: boolean;
  taxLossHarvest: boolean;
}
/** A version approved before the section choice, and the advisor record: every topic is printed. */
export const EVERY_TOPIC: ClientTopics = { crossBorder: true, manualValues: true, taxLossHarvest: true };

/**
 * What the records show about one topic: "absent" (shown not to apply: it may be left out), "present" (shown to apply)
 * or "unknown" (nothing shows either way: it is kept). The reason is the one line Deliver › Contents prints.
 */
export interface TopicFinding {
  evidence: "absent" | "present" | "unknown";
  applies: boolean;
  reason: string;
}
export type ClientTopicFindings = Record<keyof ClientTopics, TopicFinding>;

const found = (evidence: TopicFinding["evidence"], reason: string): TopicFinding => ({ evidence, applies: evidence !== "absent", reason });
/** The first present finding, else the first unknown one, else absent: a known reason outranks an unknown elsewhere. */
function strongest(findings: TopicFinding[], absent: string): TopicFinding {
  return findings.find((f) => f.evidence === "present") ?? findings.find((f) => f.evidence === "unknown") ?? found("absent", absent);
}

/**
 * Controller ruling 1: a holding's currency and country as a source stated them, never as the import or a form filled
 * them in. The country is the record's issuer country under the exposure engine's basis rule, frozen above (verified,
 * entered or corrected by the advisor). The currency counts only when the advisor corrected it: a public-source record copies the
 * holding's own currency, and an advisor-entered record carries none. A record with Claude as its source counts for nothing.
 */
/**
 * The issuer country's basis on a record, frozen for `applicable-v1`: a copy of the exposure engine's rule (fieldBasis
 * in exposureEngine.ts) as it stood when v1 was approved, kept here so a later change to how exposure judges a basis
 * can't change how a v1 version reprints. True when the advisor corrected the field, or the record is verified or
 * advisor-entered; never when no source states the field.
 */
function v1IssuerCountryStated(c: SecurityClassification): boolean {
  if (c.issuerCountry === undefined) return false;
  if (c.corrections.some((k) => k.field === "issuerCountry")) return true;
  return c.provenance.status === "verified" || c.provenance.status === "advisor_entered";
}

function statedOnRecord(r: SecurityClassification | undefined): { currency?: string; country?: string } {
  if (!r || r.provenance.source === "claude" || r.provenance.status === "ai_suggested") return {};
  return {
    ...(v1IssuerCountryStated(r) && r.issuerCountry ? { country: r.issuerCountry } : {}),
    ...(r.currency && r.corrections.some((k) => k?.field === "currency") ? { currency: r.currency } : {}),
  };
}

/**
 * Cross-border: absent only when the client's tax residency and residence are the reporting country, every account is in
 * the reporting currency (and, where its country is recorded, the reporting country), and every holding passed (current
 * and proposed, cash and liabilities included) is in the reporting currency and country and has a record stating both.
 */
export function crossBorderFinding(input: { client: Pick<ClientProfile, "reportingCountry" | "taxResidency" | "countryOfResidence" | "proposalOutputCurrency">; accounts: Account[]; holdings: Holding[]; classifications?: readonly unknown[] }): TopicFinding {
  const { client } = input;
  const country = client.reportingCountry;
  const currency = client.proposalOutputCurrency;
  if (!country || !currency) return found("unknown", "Kept: the reporting country or currency isn't recorded");
  const outside = `${currency} or ${country}`;
  const records = usableRecords(input.classifications);
  const checks: TopicFinding[] = [];
  if ((client.taxResidency && client.taxResidency !== country) || (client.countryOfResidence && client.countryOfResidence !== country)) checks.push(found("present", `Kept: the client's residence or tax residency is outside ${country}`));
  else if (!client.taxResidency || !client.countryOfResidence) checks.push(found("unknown", "Kept: the client's residence or tax residency isn't recorded"));
  if (input.accounts.some((a) => a.baseCurrency !== currency || (a.country != null && a.country !== country))) checks.push(found("present", `Kept: an account is outside ${outside}`));
  if (input.holdings.length === 0) checks.push(found("unknown", "Kept: no holdings are recorded"));
  for (const h of input.holdings) {
    const stated = statedOnRecord(recordForHolding(records, h));
    if ((h.currency && h.currency !== currency) || (h.country && h.country !== country) || (stated.currency && stated.currency !== currency) || (stated.country && stated.country !== country)) {
      checks.push(found("present", `Kept: some holdings are outside ${outside}`));
    } else if (h.currency !== currency || h.country !== country || stated.currency !== currency || stated.country !== country) {
      checks.push(found("unknown", "Kept: some holdings' currency or country isn't confirmed on a security record"));
    }
  }
  return strongest(checks, `Not included: no holdings outside ${currency} and ${country} (each confirmed)`);
}
export function crossBorderApplies(input: Parameters<typeof crossBorderFinding>[0]): boolean {
  return crossBorderFinding(input).applies;
}

// The value sources the app records that are neither a manual valuation nor unknown (a mock or placeholder is unknown).
const KNOWN_SOURCES = new Set<ValuationSource["kind"]>(["statement", "advisor_entered", "advisor_override", "market_data"]);

/** Manually valued holdings: absent only when no holding's value, used or recorded, is a manual valuation or of unknown source. */
export function manualValuesFinding(holdings: Holding[]): TopicFinding {
  if (holdings.length === 0) return found("unknown", "Kept: no holdings are recorded");
  const kinds = holdings.flatMap((h) => [resolveValuation(h).source.kind, h.valuationSource.kind]);
  if (kinds.includes("manual_valuation")) return found("present", "Kept: some values are manual valuations");
  if (kinds.some((k) => !KNOWN_SOURCES.has(k))) return found("unknown", "Kept: some values have no recorded source");
  return found("absent", "Not included: every value has a recorded source and none is a manual valuation");
}
export function manualValuesApply(holdings: Holding[]): boolean {
  return manualValuesFinding(holdings).applies;
}

/**
 * Tax-loss harvesting: absent only when no approved action is a harvest, holdings are recorded, and every lot with a
 * cost-basis question sits in an account whose tax treatment is recorded and, in a taxable account, has a known
 * unrealised gain or loss (`unrealizedGainLoss`, the one figure) that isn't a loss. No holdings is unknown (kept), as for
 * cross-border and manual values (final review F3, before any `applicable-v1` version was released).
 */
export function taxLossHarvestFinding(input: { accounts: Account[]; holdings: Holding[]; approved: Recommendation[] }): TopicFinding {
  if (input.approved.some((r) => r.type === "tax_loss_harvest")) return found("present", "Kept: an approved action is a tax-loss harvest");
  if (input.holdings.length === 0) return found("unknown", "Kept: no holdings are recorded");
  const checks: TopicFinding[] = [];
  for (const h of input.holdings) {
    if (!hasCostBasisQuestion(h)) continue;
    const account = input.accounts.find((a) => a.id === h.accountId);
    const treatment = account ? taxTreatmentStatus(account) : null;
    if (!treatment || treatment.status !== "recorded") {
      checks.push(found("unknown", "Kept: some accounts' tax treatment isn't recorded"));
      continue;
    }
    if (treatment.value !== "taxable") continue;
    const figure = unrealizedGainLoss(h);
    if (figure.status !== "known") checks.push(found("unknown", "Kept: some taxable holdings' gain or loss isn't known"));
    else if (figure.amount < 0) checks.push(found("present", "Kept: a holding in a taxable account is below its cost basis"));
  }
  return strongest(checks, "Not included: no taxable holding is below its cost basis and no action harvests a loss");
}
export function taxLossHarvestApplies(input: { accounts: Account[]; holdings: Holding[]; approved: Recommendation[] }): boolean {
  return taxLossHarvestFinding(input).applies;
}

/** The three findings for one client document: its current holdings, the evaluator's proposed holdings, the approved set and the records. */
export function clientTopicFindings(input: { client: ClientProfile; accounts: Account[]; holdings: Holding[]; proposedHoldings: Holding[]; approved: Recommendation[]; classifications?: readonly unknown[] }): ClientTopicFindings {
  return {
    crossBorder: crossBorderFinding({ client: input.client, accounts: input.accounts, holdings: [...input.holdings, ...input.proposedHoldings], classifications: input.classifications }),
    manualValues: manualValuesFinding(input.holdings),
    taxLossHarvest: taxLossHarvestFinding({ accounts: input.accounts, holdings: input.holdings, approved: input.approved }),
  };
}
export function clientTopics(input: Parameters<typeof clientTopicFindings>[0]): ClientTopics {
  const f = clientTopicFindings(input);
  return { crossBorder: f.crossBorder.applies, manualValues: f.manualValues.applies, taxLossHarvest: f.taxLossHarvest.applies };
}

/** The two exposure sections: left out when cross-border doesn't apply and Current Portfolio is printed to carry their notes. */
export const EXPOSURE_SECTIONS = ["currency_exposure", "country_exposure"] as const;
export const exposureFolds = (topics: Pick<ClientTopics, "crossBorder">, currentPortfolioPrinted: boolean) => !topics.crossBorder && currentPortfolioPrinted;

/**
 * Fix round 1 (review finding 2): what each topic leaves out of a concise client PDF, named exactly, and what still prints.
 * `omits` are the printed lines left out and `keeps` the caveats that stay, word for word as the template prints them;
 * the test checks both against the rendered document.
 */
const TOPIC_TEXT: Record<keyof ClientTopics, { label: string; stillPrints: string; omits: string[]; keeps: string[] }> = {
  crossBorder: {
    label: "Cross-border review steps in Proposed Portfolio and the implementation plan",
    stillPrints: "The country exposure note, the Tax caveat and any Cross-Border Considerations disclosure still print.",
    omits: ["Confirm cross-border tax and reporting implications for non-US holdings.", "Cross-border items reviewed with the household's tax counsel prior to execution."],
    keeps: ["Cross-border tax, reporting, and succession considerations may apply.", "cross-border tax considerations for non-US holdings"],
  },
  manualValues: {
    label: "The manually valued count (Risk and Data Sources pages) and the refresh step in the implementation plan",
    stillPrints: "The Assumptions line on manually valued holdings still prints.",
    omits: ["Manually valued holdings are refreshed in coordination with sponsors and counsel.", "Manually valued holdings", "Manually Valued"],
    keeps: ["Manually valued or sponsor-reported values are advisor estimates and may not represent realizable values."],
  },
  taxLossHarvest: {
    label: "The tax-loss harvesting line in Proposed Portfolio",
    stillPrints: "The Tax caveat still prints.",
    omits: ["Where applicable, sequence taxable events to align with the household's tax-loss harvesting calendar."],
    keeps: ["No tax analysis is included in this proposal: it calculates no realized gains, tax costs or after-tax results."],
  },
};

/**
 * Controller ruling 3: what a version approved now prints, for Deliver › Contents. Each section in the advisor's order:
 * a section turned off isn't included (no reason); an exposure section says whether the concise rule leaves it out, and
 * why; every other section is included. Then the three line-level topics, each with its reason.
 */
export function contentsInclusion(
  sections: Pick<ProposalSection, "key" | "enabled">[],
  findings: ClientTopicFindings
): {
  sections: { key: string; included: boolean; reason: string | null }[];
  topics: { key: keyof ClientTopics; label: string; included: boolean; reason: string; stillPrints: string; omits: string[]; keeps: string[] }[];
} {
  const on = (key: string) => sections.find((s) => s.key === key)?.enabled !== false;
  const folds = exposureFolds({ crossBorder: findings.crossBorder.applies }, on("current_portfolio"));
  return {
    sections: sections.map((s) => {
      if (!s.enabled) return { key: s.key, included: false, reason: null };
      if (!(EXPOSURE_SECTIONS as readonly string[]).includes(s.key)) return { key: s.key, included: true, reason: null };
      if (folds) return { key: s.key, included: false, reason: `${findings.crossBorder.reason}; its note prints on Current Portfolio` };
      if (!findings.crossBorder.applies) return { key: s.key, included: true, reason: "Kept: Current Portfolio, where its note would print, isn't included" };
      return { key: s.key, included: true, reason: findings.crossBorder.reason };
    }),
    topics: (Object.keys(TOPIC_TEXT) as (keyof ClientTopics)[]).map((key) => ({ key, ...TOPIC_TEXT[key], omits: [...TOPIC_TEXT[key].omits], keeps: [...TOPIC_TEXT[key].keeps], included: findings[key].applies, reason: findings[key].reason })),
  };
}

/**
 * Frozen with `applicable-v1` (see the note above the topic rules): a change needs `applicable-v2`.
 * Controller ruling 2: the short sections of a concise client document that continue in the box of the section printed
 * just before them (by the template's section keys), instead of starting a page of their own. Only adjacent sections
 * join, so the order never changes.
 */
const JOINS: Record<string, readonly string[]> = {
  sleeves: ["proposed"],
  recs: ["proposed", "sleeves"],
  country: ["ccy"],
  tax: ["risk"],
  apx_m: ["apx_a"],
  apx_c: ["apx_a", "apx_m"],
};
export const joinsPrevious = (key: string, previous: string): boolean => JOINS[key]?.includes(previous) ?? false;
