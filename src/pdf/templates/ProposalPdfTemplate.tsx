import * as React from "react";
import type {
  PresentedClientBrief,
  PresentedRiskAssessment,
  FxConfirmation,
  Account,
  AdvisorProfile,
  ClientProfile,
  ComplianceCheck,
  Disclosure,
  DraftInputBasis,
  Holding,
  ModelRevision,
  Proposal,
  ProposalSection,
  Recommendation,
  FxRate,
  SourceDocument,
  StrategyRevision,
} from "@/domain/types";
import { ASSET_CLASS_LABELS } from "@/domain/assetTaxonomy";
import { ACCOUNT_TYPE_LABELS, type AccountWording } from "@/domain/accountTaxonomy";
import type { DeliveryLayout } from "@/domain/deliveryLayout";
import type { HoldingCurrencyLabels } from "@/domain/holdingCurrencyLabels";
import type { RecordLayout } from "@/domain/recordLayout";
import type { ClientSections } from "@/domain/clientSections";
import type { ClientWording } from "@/domain/clientWording";
import { typeLabel } from "@/domain/recommendationTypes";
import { HELD_STRATEGY_HEADING, claudeWords, clientProse, clientTitle, heldAcross, heldOutcomes, joinedTitles, plannedWithdrawal, withdrawalApart } from "@/engines/clientWording";
import type { SecurityClassification } from "@/domain/classification";
import { recordReasoning } from "@/copilot/recordReasoning";
import { EXPOSURE_BASIS_LABEL, evaluateExposure, type ExposureBucket, type ExposureDimension } from "@/engines/exposureEngine";
import { holdingAmountLabels } from "@/engines/holdingCurrencyLabels";
import { accountTypeAndTax, costBasisStatus, taxTreatmentStatus, TAX_TREATMENT_LABEL } from "@/engines/taxFacts";
import { fromTo, proposalStory } from "@/engines/proposalStory";
import { EVERY_TOPIC, clientTopics, exposureFolds, joinsPrevious } from "@/engines/pdfDocuments";
import { originLabel } from "@/engines/recommendationOrigin";
import { describeImportIssue, importIssues } from "@/engines/importCompleteness";
import { PDF_BASE_CSS, conciseClientPrintCss } from "../styles/pdfStyles";
import { formatCalendarDate, formatCurrency, formatCurrencyCode, formatDateTime, formatPercent, formatTimestampDate } from "@/utils/formatting";
import { applyRecommendationsToProposed, applyWithActionRecord, cashShortfallsOf, reserveStatus, sectionLabel, type EvaluatorOptions } from "@/engines/proposalEngine";
import { accountBasis, exposureView, feeCoverage, findRevision, label as strategyLabel, minimumStatus, sleevePlan, sleeveRefs } from "@/engines/strategyProposals";
import { costIncomeCoverage, describeCoverage } from "@/engines/costIncome";
import { evaluateDesk } from "@/engines/allocationDesk";
import { bucketBasisText, exposureCoverageText, exposureDimensionNote, exposureDimensionTitle, exposureDimensionsShown, exposureOmittedText, exposurePct, exposurePts, snapshotDesk } from "@/engines/versionExposure";
import { strategyResultRows } from "@/engines/allocationProposal";
import { describeAnswer, questionLabel } from "@/engines/clientDiscovery";
import { basisBreakdown, describeBasisCounts, describeDateRange, describeValueDates, provenanceCounts, valueDateSummary, valueProvenance } from "@/engines/valuationProvenance";
import { currentDisclosure } from "@/domain/disclosureLibrary";
import { describeAmounts } from "@/engines/recommendationAmounts";
import { previewRecommendation } from "@/engines/recommendationPreview";
import { isKeepCurrent, isNoChangeProposal, keepCurrentProblems } from "@/engines/keepCurrent";
import { describeClientFunding, describeFunding, signedMoney, signedPct, summarizePreview } from "@/components/recommendations/recEffect";
import { resolveFxRate } from "@/engines/currencyEngine";
import { STALE_FX_DAYS, describeFxSources, fxFreshness, utcDate, utcMinute, type FxFreshness } from "@/engines/fxPolicy";
import { normalizeHoldings, type NormalizedHolding } from "@/engines/normalizationEngine";
import { coverageLabel, describeUnvalued, formatTotal, reportingValue, valuationSummary, valuationTotal } from "@/engines/valuationTotals";
import { dataQualityScore } from "@/engines/dataQualityEngine";
import { PDF_SAMPLE_NOTICE } from "@/domain/legal";
import { accentTint, checkLogoDataUrl, isValidAccentColor, resolveFirmPlaceholder } from "@/domain/branding";

// Print-safe palette used by both the pie chart and the allocation list. Order
// is significant — pie slices and bar rows pick by index so colors match.
const LEVEL_WORD = { low: "Low", moderate: "Moderate", high: "High" } as const;

const PIE_PALETTE = [
  "#172F52", // navy-700
  "#456FAE", // navy-400
  "#947629", // gold-500
  "#D2B45A", // gold-300
  "#3E4659", // ink-600
  "#647088", // slatey-500
  "#226039", // positive
  "#7A2222", // negative
  "#7B5B0F", // warning
  "#1F3F6E", // navy-600
];

interface AllocationSlice {
  label: string;
  value: number;
  pct: number;
}

// Static SVG pie chart sized for the PDF print layout. No JS, no measurement
// dependencies — works under React's renderToStaticMarkup + Puppeteer.
//
// Slices preserve their original index from the input array as their color
// index, so a slice's color matches its position in the legend even when
// other slices in the same dataset have zero value (e.g. the proposed view
// where Equity drops to 0% and Cash absorbs everything — Cash should still
// be drawn in its legend color, not in palette[0]).
function PdfPieChart({ data, size = 168 }: { data: AllocationSlice[]; size?: number }) {
  const indexed = data.map((slice, originalIndex) => ({ ...slice, originalIndex }));
  const slices = indexed.filter((d) => d.value > 0);
  if (slices.length === 0) return null;
  const cx = size / 2;
  const cy = size / 2;
  const r = (size / 2) - 1;
  const total = slices.reduce((a, s) => a + s.value, 0);

  // 100% in a single slice can't be drawn as one arc path — render a circle
  // using the surviving slice's legend color.
  if (slices.length === 1) {
    const only = slices[0];
    return (
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden>
        <circle
          cx={cx}
          cy={cy}
          r={r}
          fill={PIE_PALETTE[only.originalIndex % PIE_PALETTE.length]}
          stroke="#fff"
          strokeWidth={1.5}
        />
      </svg>
    );
  }

  let cursor = -Math.PI / 2; // start at 12 o'clock
  const paths = slices.map((slice) => {
    const angle = (slice.value / total) * Math.PI * 2;
    const a1 = cursor;
    const a2 = cursor + angle;
    cursor = a2;
    const x1 = cx + r * Math.cos(a1);
    const y1 = cy + r * Math.sin(a1);
    const x2 = cx + r * Math.cos(a2);
    const y2 = cy + r * Math.sin(a2);
    const largeArc = angle > Math.PI ? 1 : 0;
    const d = `M ${cx.toFixed(3)},${cy.toFixed(3)} L ${x1.toFixed(3)},${y1.toFixed(3)} A ${r},${r} 0 ${largeArc} 1 ${x2.toFixed(3)},${y2.toFixed(3)} Z`;
    return (
      <path
        key={slice.label}
        d={d}
        fill={PIE_PALETTE[slice.originalIndex % PIE_PALETTE.length]}
        stroke="#fff"
        strokeWidth={1.25}
      />
    );
  });

  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden>
      {paths}
    </svg>
  );
}

function PdfPieLegend({ data }: { data: AllocationSlice[] }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: "8.5pt" }}>
      {data.slice(0, 10).map((slice, i) => (
        <div key={slice.label} style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <span
            style={{
              display: "inline-block",
              width: 8,
              height: 8,
              borderRadius: 2,
              background: PIE_PALETTE[i % PIE_PALETTE.length],
              flexShrink: 0,
            }}
          />
          <span style={{ color: "var(--ink-700)", flex: 1 }}>{slice.label}</span>
          <span style={{ color: "var(--ink-900)", fontVariantNumeric: "tabular-nums" }}>
            {formatPercent(slice.pct, 1)}
          </span>
        </div>
      ))}
    </div>
  );
}

export interface ProposalPdfTemplateProps {
  /** Set only for a stored version approved under an earlier evaluator rule (snapshotTemplateProps). */
  evaluator?: EvaluatorOptions;
  client: ClientProfile;
  advisor: AdvisorProfile;
  accounts: Account[];
  holdings: Holding[];
  recommendations: Recommendation[];
  sections: ProposalSection[];
  disclosures: Disclosure[];
  proposal: Proposal;
  /** Rates for expressing proposed trades in each holding's own currency. */
  fxRates: FxRate[];
  variant: "draft" | "final";
  /** The advisor's confirmation of stale rates in use (#26). */
  fxConfirmation?: FxConfirmation | null;
  /** When the document is produced (ISO); the rate ages are computed against it. */
  now?: string;
  /** The advisor's time zone, for timestamps such as the prepared date (#28). Calendar dates don't depend on it. Defaults to the runtime's. */
  timeZone?: string;
  /** D2a: the strategy revisions the sleeves use and the pinned model revision, for the sleeves section. */
  strategies?: StrategyRevision[];
  models?: ModelRevision[];
  modelPin?: { id: string; revision: number } | null;
  /** D3: the approved version this document presents, when it presents one. */
  snapshot?: SnapshotMeta;
  /**
   * #109 (PR #110 review): the client brief to present: a version's frozen brief, or the current one for a
   * workspace draft. Absent (a version approved before the brief existed), the client page renders as it always did.
   */
  clientBrief?: PresentedClientBrief;
  /**
   * Codex's review of 54743d3 (finding 3): present on a new version and a workspace draft, the accounts table names each
   * account's type with the tax treatment the advisor recorded ("Brokerage · Tax-exempt"); absent (a version approved
   * before it), it reprints the wording it was approved with.
   */
  accountWording?: AccountWording;
  /**
   * PR 2 (DISCOVERY_SCREENS.md): the overall risk assessment to present: a version's frozen one, or the current one for a
   * workspace draft. Its row shows the advisor's reviewed level and review date, or Not assessed; never a score or a
   * default. Absent (a version approved before it), no row is printed and the client page renders as approved.
   */
  riskAssessment?: PresentedRiskAssessment;
  /**
   * Proposal delivery (PROPOSAL_DELIVERY.md): which document to render from these inputs. "client" (the default) is the
   * client PDF, led by Your Proposal; "advisor_record" is the advisor's internal record of the same approved version.
   */
  document?: "client" | "advisor_record";
  /**
   * Proposal delivery: present on a new version and a workspace draft, the client PDF leads with Your Proposal and leaves
   * the version's working record (Reviewed Package, checklist, approval note) to the advisor record; absent (a version
   * approved before it), the client PDF reprints as approved.
   */
  deliveryLayout?: DeliveryLayout;
  /**
   * Holding currency labels (#137): present on a new version and a workspace draft, the holdings appendix prints the
   * value in original currency, the approved value and the reporting value, each with its currency code; absent (a version
   * approved before it), the appendix reprints as approved (Currency, Native value).
   */
  holdingCurrencyLabels?: HoldingCurrencyLabels;
  /**
   * PR 7 (RECOMMENDATION_EXPERIENCE.md): present on a new version and a workspace draft, the client PDF's Your Proposal
   * states the approved strategy in plain language, and a version's advisor record adds Claude's Reasoning and Evidence
   * and an Exposure page; absent (a version approved before it), both reprint as approved.
   */
  recordLayout?: RecordLayout;
  /** PR 7: a version's frozen classifications, read by the advisor record's Exposure page (only with `recordLayout`). */
  classifications?: SecurityClassification[];
  /** A version's frozen import completeness records (forReadiness), listed in the advisor record. Not persisted here. */
  sourceDocuments?: SourceDocument[];
  /**
   * Final usability task 8 (FINAL_USABILITY.md): present on a new version and a workspace draft, the client PDF leaves out
   * cross-border, manual-value and tax-loss harvesting content that recorded evidence shows doesn't apply (clientTopics;
   * an unknown keeps it), and keeps every disclosure; absent (a version approved before it), it reprints every section as
   * approved. The advisor record never reads it.
   */
  clientSections?: ClientSections;
  /**
   * UI polish PR 3 (domain/clientWording): present, the client document prints the client's words, not the workflow's
   * (engines/clientWording): no attribution labels, revision clauses or evidence references, a trade group's rationale
   * once, no "no cash moves" boilerplate, and its trades' cash apart from a planned withdrawal. Absent (a version
   * approved before it), it reprints its words exactly as approved. The advisor record never reads it.
   */
  clientWording?: ClientWording;
}

/**
 * How a version is being shown: the read-only meeting view (viewing, not
 * issuing), a final document issued from it, or a watermarked draft copy.
 */
export type SnapshotPresentation = "meeting" | "issued" | "draft_copy" | "advisor_record";

export interface SnapshotMeta {
  id: string;
  version: number;
  approvedAt: string;
  approvedBy: { advisorId: string; name: string };
  note?: string;
  fingerprint: string;
  alternativeName: string;
  scopeAccountIds: string[] | null;
  inputBasis: DraftInputBasis;
  /** The shared readiness rerun on the version's frozen inputs when this document was viewed or exported. */
  readiness: ComplianceCheck[];
  /** Set on a meeting view or draft copy when final issuance would refuse the version at `checkedAt`. */
  blocked?: { checkedAt: string; reasons: { label: string; detail?: string }[] };
  presentation: SnapshotPresentation;
  /** When a document was issued from the version (issued and draft copies). */
  issuedAt?: string;
}

/** The one line that says which version this is and how it is being shown. */
export function snapshotMarker(m: SnapshotMeta, timeZone?: string): string {
  const approved = `approved ${formatDateTime(m.approvedAt, { timeZone })} by ${m.approvedBy.name || "the advisor"}`;
  if (m.presentation === "meeting") return `Viewing approved version ${m.version} (${approved}). Read-only meeting view: not an issued document.`;
  const issued = m.issuedAt ? formatDateTime(m.issuedAt, { timeZone }) : "";
  if (m.presentation === "advisor_record") return `Advisor record of approved version ${m.version} (${approved}), generated ${issued}. Internal: not for the client.`;
  if (m.presentation === "draft_copy") return `Draft copy of approved version ${m.version} (${approved}), generated ${issued}. Not a final document.`;
  return `Issued ${issued} from approved version ${m.version} (${approved}). Figures are as approved; nothing was refreshed.`;
}

/** At the top of the cover (page one, and the top of the meeting view): kept short enough to stay on that page. */
function IssuanceBlocked({ meta, timeZone }: { meta: SnapshotMeta & Required<Pick<SnapshotMeta, "blocked">>; timeZone?: string }) {
  const { checkedAt, reasons } = meta.blocked;
  const shown = reasons.slice(0, 3);
  const clip = (text: string) => (text.length > 320 ? `${text.slice(0, 319).trimEnd()}…` : text);
  return (
    <div className="pdf-issuance-blocked" role="note">
      <strong>Final PDF can&apos;t be issued from this version</strong>
      <div>
        Checked {formatDateTime(checkedAt, { timeZone })} on its frozen inputs. Approved {formatDateTime(meta.approvedAt, { timeZone })} by {meta.approvedBy.name || "the advisor"}; its figures are shown as approved. To issue, correct the cause in the workspace and approve a new version.
      </div>
      <ul>
        {shown.map((r) => (
          <li key={r.label}>
            <b>{r.label}.</b>
            {r.detail ? ` ${clip(r.detail)}` : ""}
          </li>
        ))}
      </ul>
      {reasons.length > shown.length && <div>Also not passing: {reasons.slice(shown.length).map((r) => r.label).join("; ")}.</div>}
    </div>
  );
}

function summarize(holdings: Holding[], group: (h: Holding) => string) {
  const totals = new Map<string, number>();
  // Valued holdings only; the document labels this when valuation is partial.
  for (const h of holdings) {
    const v = reportingValue(h);
    if (h.isLiability || v == null) continue;
    const key = group(h);
    totals.set(key, (totals.get(key) ?? 0) + v);
  }
  const total = Array.from(totals.values()).reduce((a, b) => a + b, 0);
  return Array.from(totals.entries())
    .map(([label, value]) => ({ label, value, pct: total > 0 ? (value / total) * 100 : 0 }))
    .sort((a, b) => b.value - a.value);
}

function pageNumber(idx: number) {
  return `Page ${idx}`;
}

/**
 * #109: the client brief on the client page: the recorded answers with their review status, what wasn't discussed
 * (unknown, not assumed), possible conflicts and missing details. A version's brief is the one frozen at approval.
 * The older profile levels are not shown as client facts; older free texts appear only, labelled, below.
 */
function ClientBriefSection({ brief, frozen, client, timeZone }: { brief: PresentedClientBrief; frozen: boolean; client: ClientProfile; timeZone?: string }) {
  const h3 = { fontFamily: "Georgia, serif", fontSize: "13pt", margin: "18pt 0 6pt" } as const;
  const status = (a: PresentedClientBrief["answers"][number]) =>
    a.status === "reviewed" ? `Reviewed${a.reviewedAt ? ` ${formatTimestampDate(a.reviewedAt, { timeZone })}` : ""}` : a.status === "review_stale" ? "Changed since review" : "Recorded, not reviewed";
  return (
    <div data-section="client-brief">
      <h3 style={{ ...h3, margin: "22pt 0 4pt" }}>Client Brief</h3>
      <p className="pdf-text" style={{ fontSize: "9pt", color: "#5b6676", margin: "0 0 8pt" }}>
        {frozen ? "As recorded and reviewed by the advisor when this version was approved" : "As recorded by the advisor; current, not yet approved"}: {brief.counts.answered} of {brief.counts.total} questions answered, {brief.counts.reviewed} reviewed.
        {" "}These are the advisor&apos;s records of what the client said; amounts are the client&apos;s instructions, not reserves the proposal enforces.
      </p>
      {brief.answers.length > 0 && (
        <table className="pdf-table">
          <thead>
            <tr><th>Question</th><th>Recorded answer</th><th>Status</th></tr>
          </thead>
          <tbody>
            {brief.answers.map((a) => (
              <tr key={a.question}>
                <td>{a.label}</td>
                <td>{a.answer}{a.clarification ? <span style={{ color: "#5b6676" }}> — {a.clarification}</span> : null}</td>
                <td>{status(a)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {brief.notDiscussed.length > 0 && (
        <p className="pdf-text" style={{ marginTop: 8 }}>
          <strong>Not discussed (unknown):</strong> {brief.notDiscussed.map((q) => q.label).join(", ")}.
        </p>
      )}
      {brief.conflicts.length > 0 && (
        <>
          <h3 style={h3}>Possible conflicts to resolve with the client</h3>
          <ul className="pdf-text">{brief.conflicts.map((c) => <li key={c}>{c}</li>)}</ul>
        </>
      )}
      {brief.missingDetails.length > 0 && (
        <>
          <h3 style={h3}>Details still missing</h3>
          <ul className="pdf-text">{brief.missingDetails.map((c) => <li key={c}>{c}</li>)}</ul>
        </>
      )}
      {brief.restrictionsOnFile.length > 0 && (
        <p className="pdf-text">Restricted investments on file, not confirmed in discovery: {brief.restrictionsOnFile.join(", ")}.</p>
      )}
      {(client.investmentObjective || client.specialInstructions) && (
        <>
          <h3 style={h3}>Earlier profile notes (not part of the reviewed brief)</h3>
          {client.investmentObjective && <p className="pdf-text">Investment objective: {client.investmentObjective}</p>}
          {client.specialInstructions && <p className="pdf-text">Special instructions: {client.specialInstructions}</p>}
        </>
      )}
    </div>
  );
}

export function ProposalPdfTemplate(props: ProposalPdfTemplateProps) {
  const { client, advisor, accounts, recommendations, sections, disclosures, proposal, fxRates, variant } = props;
  const brief = props.clientBrief;
  // The client's output currency is the only reporting currency: holdings are
  // normalized into it and readiness uses it. The proposal keeps no copy.
  const reportingCurrency = client.proposalOutputCurrency;
  // Value every holding here from its amount and the current rates, whatever
  // reporting value it arrived with, so the PDF route and the preview can't
  // render a cached figure for a holding that has lost its rate.
  const holdings = normalizeHoldings(props.holdings, fxRates, reportingCurrency);
  // When it was prepared: a timestamp, shown in the advisor's time zone so the
  // server-rendered PDF and the in-app preview agree (#28).
  const today = formatTimestampDate(props.now ?? new Date().toISOString(), { timeZone: props.timeZone, month: "long", locale: client.locale ?? "en-US" });
  const isDraft = variant === "draft";
  const snap = props.snapshot;
  // Proposal delivery: the advisor record is a version's internal document; without a version there is only the client one.
  const isRecord = props.document === "advisor_record" && !!snap;
  // The client-story layout: Your Proposal first, and a version's working record kept for the advisor record.
  const storyLayout = !!props.deliveryLayout;
  // PR 7: the evidence layout (the strategy in plain language; the record's reasoning and exposure pages).
  const evidenceLayout = !!props.recordLayout;
  // UI polish PR 3: a version approved with the wording marker gets the client's words in its client document
  // (engines/clientWording). An older version, and the advisor record, print every word as approved.
  const wording = !isRecord && !!props.clientWording;
  // UI polish PR 4 (8g): a record's title as the client reads it; a strategy title still holding a figure Stratovell
  // couldn't match prints a plain heading. Leg titles are Stratovell's own and never held.
  // A title Claude wrote (a strategy's or a one-off draft's) still holding an unmatched figure prints Stratovell's own
  // heading: the strategy heading, or the action's type. Leg titles are Stratovell's own (Codex review of #188).
  const clientHeading = (r: Pick<Recommendation, "type" | "title" | "heldSentences" | "heldFigures" | "confirmedFigures" | "allocationStrategy" | "allocationLeg">) =>
    clientTitle(r.title, r, r.allocationStrategy ? HELD_STRATEGY_HEADING : r.allocationLeg ? undefined : typeLabel(r.type));
  // The trades carried out together: a linked group, or the legs of one allocation group.
  const groupKey = (r: Recommendation) => r.linked?.groupId ?? r.allocationLeg?.groupId ?? null;
  // Branding is re-validated here so an invalid value can never reach the
  // document, whichever caller rendered it.
  const logo = advisor.logoDataUrl && checkLogoDataUrl(advisor.logoDataUrl).ok ? advisor.logoDataUrl : undefined;
  const accent = isValidAccentColor(advisor.accentColor) ? advisor.accentColor : undefined;

  const enabled = (key: string) => sections.find((s) => s.key === key)?.enabled !== false;
  // Page titles come from the section key, as the builder's labels do.
  const titleOf = (key: string) => sectionLabel({ key, label: key, enabled: true });
  // Any advisor-approved rec drives the Proposed view's math. The
  // Include-in-PDF toggle only controls whether the rec's prose appears in
  // the Recommendations section — it should not silently zero out the
  // before/after analysis.
  const proposedRecs = recommendations.filter((r) => r.approvedByAdvisor);
  const approvedRecs = recommendations.filter((r) => r.approvedByAdvisor && r.includeInPdf);
  const remainingRecs = recommendations.filter((r) => !r.approvedByAdvisor && r.includeInPdf);
  // Recommendation builder: the approved proposal keeps the current holdings, with nothing else changing them,
  // and the Keep current itself is in the document (its reason is what is printed).
  const noChange = approvedRecs.some(isKeepCurrent) && isNoChangeProposal(keepCurrentProblems({ holdings, accounts, recommendations, fx: { reportingCurrency, rates: fxRates } }));
  const pdfMoney = (n: number) => (n < 0 ? `−${formatCurrency(-n, reportingCurrency)}` : formatCurrency(n, reportingCurrency));

  // Proposed allocation reflects every advisor-approved recommendation,
  // independent of whether it's included in the PDF prose. Each rec's
  // intent is interpreted by applyRecommendationsToProposed (sell zeroes,
  // reduce subtracts, increase/buy adds, with offsetting cash flow).
  const now = props.now ? new Date(props.now) : new Date();
  const fx = { reportingCurrency, rates: fxRates, now };
  // Recommendation builder: the effect each approved linked recommendation shows in the editor, on this document's
  // holdings, rates and approved set. A version approved under an earlier evaluator rule prints none.
  const effectOf = (r: Recommendation) => {
    if (props.evaluator || !r.relatedHoldingId) return null;
    const p = previewRecommendation({ rec: r, holdings, recommendations, accounts, fx, sourceDocuments: [] });
    return p.standalone?.applied && p.standalone.position ? p : null;
  };
  // The rates the calculations below actually use, with their age (#26).
  const fxStatus = fxFreshness({ holdings: props.holdings, accounts, recommendations, fxRates, reportingCurrency, confirmation: props.fxConfirmation ?? null, now });
  // Each rate's own source, not a blanket "ECB" (sources can be mixed).
  const fxSources = describeFxSources(fxStatus.inUse);
  const proposed = applyRecommendationsToProposed(holdings, proposedRecs, accounts, fx, props.evaluator);
  const proposedHoldings = proposed.holdings;
  const cashShortfalls = cashShortfallsOf(proposedHoldings, accounts, fx);
  // Approved recommendations left out of the proposed view for lack of an FX rate.
  const unconverted = proposed.unresolved;

  // D3: a version presents its investment scope. Its amounts, weights and
  // exposure come from the shared evaluator over that scope (the desk's
  // approved view, as the version's results do); assets outside the scope and
  // every liability are household context, kept out of the denominators.
  // Readiness, valuation and FX warnings stay household-wide. A document with
  // no version keeps its household-wide figures.
  // PR 8: the one desk for a version, shared with Deliver's in-app exposure view.
  const desk = snap ? snapshotDesk({ holdings, accounts, approved: proposedRecs, fx, snapshot: snap, modelPin: props.modelPin, evaluator: props.evaluator }) : null;
  const inScope = desk ? new Set(desk.scope.accountIds) : null;
  const scoped = <T extends Holding>(hs: T[]): T[] => (inScope ? hs.filter((h) => inScope.has(h.accountId) && !h.isLiability && h.assetClass !== "liability") : hs);
  const scopeTag = desk ? " (investment scope)" : "";
  const scopeHoldings = scoped(holdings);
  const scopeProposed = scoped(proposedHoldings);
  const deskSlices = (k: "current" | "proposed") =>
    desk!.rows
      .filter((r) => Math.abs(r[k]) > 1e-9)
      .map((r) => ({ label: r.label, value: r[k], pct: (k === "current" ? r.currentPct : r.proposedPct) ?? 0 }))
      .sort((a, b) => b.value - a.value);

  const nw = valuationSummary(holdings);
  // Partial or unavailable totals are labeled; charts describe valued holdings only.
  const valuedOnly = nw.complete ? "" : " (valued holdings only)";
  const unvaluedNote = describeUnvalued(nw, reportingCurrency);
  const allocClass = desk ? deskSlices("current") : summarize(holdings, (h) => ASSET_CLASS_LABELS[h.assetClass] ?? "Other");
  const allocCurrency = summarize(scopeHoldings, (h) => h.currency);
  const allocCountry = summarize(scopeHoldings, (h) => h.country ?? "Unknown");
  const investible = scopeHoldings.filter((h) => !h.isLiability);
  const investibleTotal = valuationTotal(investible);
  // Denominator for the valued subset's percentages (see `valuedOnly`).
  const totalInvestible = investibleTotal.value ?? 0;
  const valuedInvestible = investible.filter((h) => reportingValue(h) != null);
  const liabilitiesLabel = nw.liabilities.value == null ? "Unavailable" : formatCurrency(Math.abs(nw.liabilities.value), reportingCurrency, { compact: true });
  const noConversion = !fxSources && nw.complete && unconverted.length === 0;
  const netWorthLabel = desk ? "Household net worth" : "Net Worth";
  const investibleLabel = desk ? "Investment scope" : "Investible Assets";
  const liabilitiesTitle = desk ? "Household liabilities" : "Liabilities";
  const scopeNote = desk ? ` Figures cover the investment scope only; assets outside it and liabilities are household context, listed under ${storyLayout && !isRecord ? "Your Proposal" : "Reviewed Package"}.` : "";
  const allocProposedClass = desk ? deskSlices("proposed") : summarize(proposedHoldings, (h) => ASSET_CLASS_LABELS[h.assetClass] ?? "Other");
  // D2a: proposed manager/strategy sleeves in this result, shown in their own
  // section: target (from the pinned model) against funded (the evaluator's
  // result, in the sleeve's currency), minimum, fees and look-through exposure.
  const strategies = props.strategies ?? [];
  const sleeveRefsById = sleeveRefs(proposedRecs);
  const sleeveHoldings = proposedHoldings.filter((h) => sleeveRefsById.has(h.id));
  const sleeveNames = sleeveHoldings.map((h) => strategyLabel(sleeveRefsById.get(h.id)!));
  const pinnedModel = props.modelPin ? findRevision(props.models ?? [], props.modelPin.id, props.modelPin.revision) ?? null : null;
  const sleeveRows = [...new Map(proposedRecs.filter((r) => r.destination?.strategy && !r.relatedHoldingId).map((r) => [r.destination!.id, r] as const)).values()].map((r) => {
    const d = r.destination!;
    const ref = d.strategy!;
    const def = findRevision(strategies, ref.id, ref.revision);
    const left = proposed.blocked.find((b) => b.recommendationIds.includes(r.id));
    const position = proposedHoldings.find((h) => h.id === d.id);
    const funded = left || !position ? 0 : position.nativeMarketValue;
    const plan = pinnedModel?.kind === "strategy" ? sleevePlan({ model: pinnedModel, strategies, basis: accountBasis({ account: accounts.find((a) => a.id === d.accountId), holdings, fx }) }) : null;
    const target = plan?.basis.ok ? plan.rows.find((x) => x.strategy.id === ref.id && x.strategy.revision === ref.revision) : undefined;
    return {
      id: d.id,
      label: strategyLabel(ref),
      account: accounts.find((a) => a.id === d.accountId)?.name ?? d.accountId,
      currency: d.currency,
      target: target ? { amount: target.target, weight: target.weight } : null,
      funded,
      blocked: left?.reason ?? null,
      minimum: minimumStatus(ref.minimum, funded, !!ref.review),
      review: ref.review?.note ?? null,
      fees: def ? feeCoverage(def.fees) : "Strategy revision not included",
    };
  });
  // A version's exposure is the desk's, over its scope's positions.
  const exposure = exposureView({
    positions: desk ? desk.positions : proposedHoldings.filter((h) => !h.isLiability).map((h) => ({ id: h.id, assetClass: h.assetClass, proposed: reportingValue(h), accountId: h.accountId })),
    recommendations: proposedRecs,
    strategies,
  });

  // Final usability task 8: which of the three topics this client PDF prints. Only a version approved with the marker, or a
  // workspace draft, leaves one out, and only when recorded evidence shows it doesn't apply; the advisor record and an
  // older version print every one.
  // Controller ruling 1: a holding's currency and country count only as a record states them (a version's frozen records).
  const topics = !isRecord && props.clientSections ? clientTopics({ client, accounts, holdings, proposedHoldings, approved: proposedRecs, classifications: props.classifications ?? [] }) : EVERY_TOPIC;
  // Every holding in the base currency and country: the exposure pages would each show one 100% slice. Their notes move to
  // Current Portfolio word for word, so they are left out only when that page is printed.
  const exposureFolded = exposureFolds(topics, enabled("current_portfolio"));
  // The pages after them keep consecutive numbers when they are folded.
  const foldedPages = exposureFolded ? [enabled("currency_exposure"), enabled("country_exposure")].filter(Boolean).length : 0;
  const laterEyebrow = (n: number) => String(n - foldedPages).padStart(2, "0");
  // The two exposure pages' notes, printed on their pages or, folded, on Current Portfolio. Each page states the scope;
  // folded together, the scope sentence is printed once, after the last note (fix round 1).
  const currencyNote = (scope: string) => (
    <>
      Currency exposure is computed from native-denominated holdings,{" "}
      {fxSources
        ? `converted to ${reportingCurrency} using ${fxSources}.`
        : noConversion
        ? `all already in ${reportingCurrency}, so no currency conversion was needed.`
        : `but no usable exchange rate is stored to convert them to ${reportingCurrency}.`}{" "}
      Hedging positions, if any, are presented separately in the appendix.{scope}
    </>
  );
  const countryNote = (scope: string) => <>Country exposure reflects each holding&apos;s primary country of issuance, not the underlying revenue or operational footprint. Cross-border tax, reporting, and succession considerations may apply.{scope}</>;

  // Align legend ordering with the current allocation so colors stay stable
  // across the Current → Proposed pair (a label keeps the same color even if
  // its rank changes between the two pies).
  const orderIndex = new Map(allocClass.map((s, i) => [s.label, i] as const));
  const allocProposedClassOrdered = [...allocProposedClass].sort(
    (a, b) => (orderIndex.get(a.label) ?? 99) - (orderIndex.get(b.label) ?? 99)
  );

  const dq = dataQualityScore(holdings.flatMap((h) => h.dataQuality));
  const stale = holdings.filter((h) => h.priceFreshness === "stale").length;
  const mockCount = holdings.filter((h) => h.valuationSource.kind === "mock").length;
  // What each value is based on: the valuation the resolver uses, with its own date (R18).
  const provenance = new Map(holdings.map((h) => [h.id, valueProvenance(h)]));
  const basisCounts = provenanceCounts(holdings);
  const manualCount = basisCounts.manual;
  const valueDates = describeValueDates(valueDateSummary(holdings));

  let pageIdx = 1;
  const pages: React.ReactNode[] = [];

  // ---------- COVER ----------
  pages.push(
    <div className="pdf-cover" key="cover">
      <div>
        {snap?.blocked && <IssuanceBlocked meta={{ ...snap, blocked: snap.blocked }} timeZone={props.timeZone} />}
        <div className="pdf-cover-eyebrow">{isRecord ? "Advisor Decision Record" : "Confidential Wealth Proposal"}</div>
        {logo && (
          <div style={{ display: "inline-flex", background: "white", borderRadius: 6, padding: "6pt 9pt", marginTop: "0.2in" }}>
            <img src={logo} alt={`${advisor.firmName} logo`} style={{ maxHeight: "0.45in", maxWidth: "2.2in", objectFit: "contain" }} />
          </div>
        )}
        <div className="pdf-cover-firm" style={{ marginTop: "0.25in" }}>{advisor.firmName}</div>
      </div>
      <div>
        <h1 className="pdf-title" style={{ color: "white" }}>{client.householdName ?? client.fullName}</h1>
        <div style={{ marginTop: "0.18in", fontSize: "11pt", color: "rgba(255,255,255,0.85)" }}>{proposal.title}</div>
        {isRecord && (
          <div className="pdf-record-label" style={{ marginTop: "0.12in", fontSize: "11pt", color: "#F1E7C7" }}>
            Advisor record: internal, not for the client. It traces approved version {snap!.version} to its evidence; the client PDF issued from that version prints the same fingerprint.
          </div>
        )}
        <div style={{ marginTop: "0.4in", display: "grid", gridTemplateColumns: "1fr 1fr", rowGap: "8pt", columnGap: "0.5in", maxWidth: "5in" }}>
          <div className="pdf-cover-meta">
            <div className="pdf-cover-eyebrow" style={{ marginBottom: 2 }}>Advisor</div>
            <div>{advisor.name}</div>
            <div>{advisor.email}</div>
          </div>
          <div className="pdf-cover-meta">
            <div className="pdf-cover-eyebrow" style={{ marginBottom: 2 }}>Date</div>
            <div>{today}</div>
            <div className="pdf-cover-eyebrow" style={{ marginBottom: 2, marginTop: 8 }}>Reporting</div>
            <div>{client.reportingCountry} · {reportingCurrency}</div>
          </div>
        </div>
      </div>
      <div>
        <div className="pdf-disclaimer">
          <strong>{PDF_SAMPLE_NOTICE}</strong> The names, firm, holdings and figures in this document are fictional and were produced to demonstrate software. Values, sources, and assumptions are disclosed in the body of this document.
        </div>
        <div className="pdf-cover-meta" style={{ marginTop: "0.35in" }}>
          <span className="pdf-pill warn" style={{ background: "rgba(255,255,255,0.12)", color: "#F1E7C7", borderColor: "rgba(255,255,255,0.25)", marginRight: 8 }}>SAMPLE — demonstration only</span>
          {isDraft && (
            <span className="pdf-pill warn" style={{ background: "rgba(255,255,255,0.12)", color: "#F1E7C7", borderColor: "rgba(255,255,255,0.25)" }}>DRAFT — for advisor review</span>
          )}
        </div>
        {snap && (
          <div className="pdf-cover-meta pdf-snapshot-marker" style={{ marginTop: "0.2in" }}>
            {snapshotMarker(snap, props.timeZone)} Fingerprint {snap.fingerprint}.
          </div>
        )}
      </div>
    </div>
  );

  const headerline = (title: string, eyebrow?: string) => (
    <div className="pdf-headerline">
      <div className="left">
        {eyebrow && <span className="pdf-eyebrow" style={{ marginRight: 12 }}>{eyebrow}</span>}
        {title}
      </div>
      <div className="right" style={{ display: "flex", alignItems: "center", gap: 8 }}>
        {logo && <img src={logo} alt="" style={{ maxHeight: "12pt", maxWidth: "0.9in", objectFit: "contain" }} />}
        {isRecord ? `Advisor record · internal · ${client.householdName ?? client.fullName}` : client.householdName ?? client.fullName}
      </div>
    </div>
  );
  type Joined = { key: string; title: string; eyebrow?: string; children: React.ReactNode };
  function PageWrap({ title, children, eyebrow, joined }: { title: string; children: React.ReactNode; eyebrow?: string; joined?: Joined[] }) {
    pageIdx += 1;
    const num = pageIdx - 1;
    return (
      <div className="pdf-page" key={`p${pageIdx}`}>
        {/* Every page carries a watermark: DRAFT for working copies, SAMPLE for
            "final" output, since this demo never produces a real deliverable. */}
        <div className="pdf-watermark">{isDraft ? "DRAFT" : "SAMPLE"}</div>
        {headerline(title, eyebrow)}
        <div style={{ position: "relative", zIndex: 1 }}>{children}</div>
        {/* Controller ruling 2: a short section that shares this box, with its own heading line and number. */}
        {joined?.map((j) => (
          <div className="pdf-joined" data-section={j.key} key={j.key}>
            {headerline(j.title, j.eyebrow)}
            <div style={{ position: "relative", zIndex: 1 }}>{j.children}</div>
          </div>
        ))}
        <div className="pdf-sample-notice">{PDF_SAMPLE_NOTICE}</div>
        <div className="pdf-footer">
          <span>{advisor.firmName} · Prepared {today}{snap ? ` · Approved version ${snap.version}` : ""}</span>
          <span>{pageNumber(num)}</span>
        </div>
      </div>
    );
  }

  // ---------- YOUR PROPOSAL (Proposal delivery: the client PDF leads with the decision) ----------
  // The client's goal, what changes (or that nothing does) and why, from the evaluator's result this document already
  // computed. Every approved action that changes a holding is shown, even one whose prose is left out.
  // Which approved actions change a modeled value, from the evaluator's own action record on the same inputs (none for a
  // version under an earlier evaluator rule): an action applied without changing any value is said to leave it as it is.
  const modeled = props.evaluator
    ? null
    : new Set(applyWithActionRecord(holdings, proposedRecs, accounts, fx).applied.filter((a) => Math.abs(a.after - a.before) >= 0.005).map((a) => a.recommendationId));
  const story = proposalStory({ client, brief, holdings, proposedHoldings, accounts, approved: proposedRecs, noChange, modeled });
  const h3 = { fontFamily: "Georgia, serif", fontSize: "13pt", margin: "18pt 0 6pt" } as const;
  if (!isRecord && storyLayout) {
    const notValued = `not valued in ${reportingCurrency}`;
    // PR 7: an approved strategy shown to the client is stated once, under The strategy, in its approved words.
    const strategyRecs = evidenceLayout ? approvedRecs.filter((r) => r.allocationStrategy) : [];
    const strategyIds = new Set(strategyRecs.map((r) => r.id));
    const whyReasons = story.reasons.filter((r) => !strategyIds.has(r.id));
    // UI polish PR 3: the trades of one group with the same reason are one item, the reason stated once.
    const whyItems: { key: string; group: string | null; titles: string[]; why: string | null; unchangedModel: boolean }[] = [];
    if (wording) {
      const byId = new Map(recommendations.map((r) => [r.id, r] as const));
      for (const r of whyReasons) {
        const rec = byId.get(r.id);
        const why = clientProse(r.why, rec);
        const group = rec ? groupKey(rec) : null;
        const title = rec ? clientHeading({ ...rec, title: r.title }) : clientTitle(r.title);
        const same = group ? whyItems.find((x) => x.group === group && x.why === why) : undefined;
        if (same) {
          same.titles.push(title);
          same.unchangedModel = same.unchangedModel && r.unchangedModel;
        } else whyItems.push({ key: r.id, group, titles: [title], why, unchangedModel: r.unchangedModel });
      }
    }
    // Whether the approved actions reach a strategy's mix, in words: the shared evaluator over the strategy's own scope.
    const reach = (st: NonNullable<Recommendation["allocationStrategy"]>): string => {
      const result = evaluateDesk({
        holdings,
        accounts,
        recommendations: proposedRecs,
        draft: { id: "story_strategy", name: "", scopeAccountIds: st.basis.scopeAccountIds, memberIds: [], targets: {}, inputBasis: null, createdAt: "", updatedAt: "" },
        fx,
        view: "approved",
        evaluator: props.evaluator,
      });
      const off = strategyResultRows(st, result.rows).filter((x) => x.notImplementedPts !== 0);
      const valuedOnly = result.unvalued.length > 0 ? " Some holdings couldn't be valued, so this compares valued holdings only." : "";
      if (off.length === 0) return `${st.outcome === "maintain" ? "The approved actions keep your current mix." : "The approved actions reach the proposed mix."}${valuedOnly}`;
      const parts = off.map((x, i) => `${x.label}${i === 0 ? " is" : ""} ${Math.abs(x.notImplementedPts).toFixed(1)} points ${x.notImplementedPts > 0 ? "below" : "above"} it`);
      const list = parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
      return `The approved actions don't fully reach the proposed mix: ${list}.${valuedOnly}`;
    };
    const storyStrategy = strategyRecs.length > 0 && (
      <>
        <h3 style={h3}>The strategy</h3>
        {strategyRecs.map((r) => (
          <div key={r.id} data-testid="story-strategy">
            {wording ? (
              (() => {
                const why = clientProse(r.rationale, r);
                return (
                  <p className="pdf-text">
                    <strong>{`${clientHeading(r)}${why ? ":" : "."}`}</strong>
                    {why ? ` ${why}` : ""}
                  </p>
                );
              })()
            ) : (
              <p className="pdf-text">
                <strong>{r.title}:</strong> {r.rationale}
              </p>
            )}
            <p className="pdf-text">
              {reach(r.allocationStrategy!)}
              {enabled("recommendations") ? " The proposed mix and the result are set out under Advisor Recommendations." : ""}
            </p>
          </div>
        ))}
      </>
    );
    // A household-context balance, saying which figure is current and which is proposed (the version's own results).
    const balances = (now: number | null, after: number | null) =>
      now == null
        ? notValued
        : after == null || Math.abs(after - now) < 0.005
          ? `${pdfMoney(now)} currently, unchanged in this proposal`
          : `${pdfMoney(now)} currently, ${pdfMoney(after)} proposed`;
    const storyWhy = (
      <>
        {storyStrategy}
        {(!evidenceLayout || whyReasons.length + story.leftOut > 0) && <h3 style={h3}>Why</h3>}
        {whyReasons.length > 0 &&
          (wording ? (
            <ol className="pdf-text" style={{ paddingLeft: 18 }} data-testid="story-why">
              {whyItems.map((r) => (
                <li key={r.key}>
                  <strong>{joinedTitles(r.titles)}</strong>
                  {r.why ? `: ${r.why}` : "."}
                  {story.outcome === "change" && r.unchangedModel ? `${r.why && !/[.!?]$/.test(r.why) ? "." : ""} ${r.titles.length > 1 ? "These actions don't" : "This action doesn't"} change the modeled allocation.` : ""}
                </li>
              ))}
            </ol>
          ) : (
            <ol className="pdf-text" style={{ paddingLeft: 18 }} data-testid="story-why">
              {whyReasons.map((r) => (
                <li key={r.id}>
                  <strong>{r.title}</strong>
                  {r.why ? `: ${r.why}` : "."}
                  {story.outcome === "change" && r.unchangedModel ? `${r.why && !/[.!?]$/.test(r.why) ? "." : ""} This action doesn't change the modeled allocation.` : ""}
                </li>
              ))}
            </ol>
          ))}
        {/* Left out of the client PDF (includeInPdf: false): counted, never named; its effect is in the figures. */}
        {story.leftOut > 0 && (
          <p className="pdf-text" data-testid="story-left-out">
            {story.leftOut === 1
              ? "One other approved action is part of this proposal; its effect is included in the figures throughout this document."
              : `${story.leftOut} other approved actions are part of this proposal; their effects are included in the figures throughout this document.`}
          </p>
        )}
      </>
    );
    pages.push(
      <PageWrap key="story" title="Your Proposal" eyebrow="00">
        <div data-section="your-proposal">
          <h3 style={{ ...h3, marginTop: 0 }}>Your goal</h3>
          {story.goal.source === "none" ? (
            <p className="pdf-text" data-testid="story-goal">Your goals weren&apos;t recorded for this proposal.</p>
          ) : (
            <p className="pdf-text" data-testid="story-goal">
              {story.goal.source === "earlier_profile" ? "From your earlier profile: " : ""}
              {story.goal.objectives && <>Objectives: {story.goal.objectives}{story.goal.clarification ? ` (${story.goal.clarification})` : ""}.</>}
              {story.goal.timeHorizon && <> Time horizon: {story.goal.timeHorizon}.</>}
            </p>
          )}
          {story.outcome === "keep_current" ? (
            <>
              <h3 style={h3}>What stays the same</h3>
              <p className="pdf-text" data-testid="story-outcome">
                Nothing changes: we recommend keeping your current holdings
                {investibleTotal.value != null ? `, ${formatCurrency(investibleTotal.value, reportingCurrency)}${desk ? " in the investment scope" : ""}` : ""}.
              </p>
              <h3 style={h3}>Why</h3>
              {(wording ? story.keepReasons.map((x) => clientProse(x, heldAcross(approvedRecs))).filter((x): x is string => x != null) : story.keepReasons).map((reason, i) => (
                <p className="pdf-text" key={i} data-testid="story-why">{reason}</p>
              ))}
            </>
          ) : story.outcome === "none" ? (
            <>
              <h3 style={h3}>What changes</h3>
              <p className="pdf-text" data-testid="story-outcome">No approved recommendation changes your holdings in this {snap ? "version" : "draft"}.</p>
            </>
          ) : story.outcome === "no_modeled_change" ? (
            <>
              {/* Approved actions the evaluator applies without changing a value (a tax-loss harvest, for one): not a Keep current. */}
              <h3 style={h3}>What changes</h3>
              <p className="pdf-text" data-testid="story-outcome">
                {story.reasons.length + story.leftOut === 1 ? "The approved action doesn't" : "The approved actions don't"} change the modeled allocation
                {investibleTotal.value != null ? `: your holdings stay at ${formatCurrency(investibleTotal.value, reportingCurrency)}${desk ? " in the investment scope" : ""}, in the same mix` : ""}.
              </p>
              {storyWhy}
            </>
          ) : (
            <>
              <h3 style={h3}>What changes</h3>
              <ul className="pdf-text" style={{ paddingLeft: 18 }} data-testid="story-outcome">
                {story.changes.map((c) => (
                  <li key={c.holdingId}>
                    {c.kind === "owed" ? "Amount owed on " : ""}
                    {c.name} in {c.accountName}: {fromTo(c.before, c.after, pdfMoney, notValued)}.
                  </li>
                ))}
              </ul>
              <p className="pdf-text" data-testid="story-unchanged">
                {story.unchanged.count === 0 ? "No other holding stays as it is." : story.unchanged.count === 1 ? "Your other holding stays as it is." : `Your other ${story.unchanged.count} holdings stay as they are.`}
              </p>
              {storyWhy}
            </>
          )}
          {desk && (
            <p className="pdf-text" style={{ marginTop: 12 }} data-testid="story-scope">
              This proposal covers {desk.scope.accounts.map((a) => a.name).join(", ") || "no account"}.
              {desk.context.accounts.length + desk.liabilities.lines.length > 0
                ? ` Household context, shown for reference and not included in its figures: ${[
                    ...desk.context.accounts.map((a) => `${a.name}: ${balances(a.value, a.proposed)}`),
                    ...desk.liabilities.lines.map((l) => `${l.name} (${l.accountName}), amount owed: ${balances(l.value == null ? null : Math.abs(l.value), l.proposed == null ? null : Math.abs(l.proposed))}`),
                  ].join("; ")}.`
                : ""}
            </p>
          )}
          <p className="pdf-text" style={{ marginTop: 12, color: "#5b6676", fontSize: "9pt" }}>
            {snap
              ? `These are the figures of approved version ${snap.version}, in ${reportingCurrency}. The pages that follow show the detail behind them.`
              : `These are the current draft's figures, in ${reportingCurrency}. The pages that follow show the detail behind them.`}
          </p>
        </div>
      </PageWrap>
    );
  }

  // ---------- ADVISOR RECORD (Proposal delivery): the decision traced to its evidence and the exact version ----------
  if (snap && isRecord) {
    const accountOf = (id: string | undefined) => accounts.find((a) => a.id === id);
    // How the version valued a holding in the reporting currency: the shared normalization of its frozen holdings and
    // rates (the value every figure uses), never a rate looked up again from the holding's statement currency.
    const fxEvidence = (h: NormalizedHolding): string => {
      const v = h.valuation;
      const used = `Value used in ${v.currency}${v.currency !== h.currency ? ` (statement currency ${h.currency})` : ""}`;
      if (v.status === "unvalued") return `${used}: ${formatCurrencyCode(v.amount, v.currency)}; this version has no ${v.currency}/${reportingCurrency} rate, so it isn't valued in the reporting currency.`;
      if (v.currency === reportingCurrency) return `${used}: ${pdfMoney(v.amount)}, the reporting currency, so no conversion.`;
      const leg = v.rateLegs[0];
      const how = v.rateLegs.length > 1 ? `, a cross rate through USD (${v.rateLegs.map((l) => `${l.base}/${l.quote} ${fxRateText(l.rate)}`).join(", ")})` : leg && leg.base !== v.currency ? `, the inverse of the stored ${leg.base}/${leg.quote} ${fxRateText(leg.rate)}` : "";
      return `${used}: ${formatCurrencyCode(v.amount, v.currency)} at ${v.currency}/${reportingCurrency} ${fxRateText(v.rate)} (${v.rateSource}, ${formatCalendarDate(v.rateAsOf.slice(0, 10))}${how}) = ${h.reportingMarketValue == null ? `not valued in ${reportingCurrency}` : pdfMoney(h.reportingMarketValue)} reporting value.`;
    };
    const actions = proposedRecs.filter((r) => !isKeepCurrent(r));
    const keep = proposedRecs.filter(isKeepCurrent);
    const owedLines = story.changes.filter((c) => c.kind === "owed").length;
    const lines = story.changes.length - owedLines;
    // Approved actions (shown to the client or not) the evaluator applied without changing a value.
    const flat = modeled ? actions.filter((r) => !modeled.has(r.id)).length : 0;
    const failing = snap.readiness.filter((c) => !c.passed);
    const issues = importIssues(props.sourceDocuments ?? [], props.holdings);
    const unvalued = holdings.filter((h) => !h.isLiability && reportingValue(h) == null);
    // The advisor's own text as one sentence: a closing period only when it has no ending punctuation of its own.
    const sentence = (x: string | undefined, none: string) => {
      const t = x?.trim();
      return !t ? `${none}.` : /[.!?]["')\]]?$/.test(t) ? t : `${t}.`;
    };
    pages.push(
      <PageWrap key="trace" title="Decision Trace" eyebrow="R1">
        <div data-section="decision-trace">
          <p className="pdf-text">{snapshotMarker(snap, props.timeZone)}</p>
          <dl className="pdf-kv" style={{ marginTop: 8 }}>
            <dt>Version</dt><dd>{snap.version}</dd>
            <dt>Approved</dt><dd>{formatDateTime(snap.approvedAt, { timeZone: props.timeZone })} by {snap.approvedBy.name || "the advisor"}</dd>
            <dt>Approval note</dt><dd>{snap.note?.trim() || "None recorded"}</dd>
            <dt>Fingerprint</dt><dd>{snap.fingerprint}: checked against the version&apos;s contents and results when this record was generated</dd>
            <dt>Alternative</dt><dd>{snap.alternativeName}</dd>
          </dl>

          <h3 style={h3}>The client&apos;s goal and the evidence for it</h3>
          {brief ? (
            <>
              <p className="pdf-text">
                Client brief frozen in this version: {brief.counts.answered} of {brief.counts.total} answered, {brief.counts.reviewed} reviewed{brief.lastReviewedAt ? ` (last reviewed ${formatTimestampDate(brief.lastReviewedAt, { timeZone: props.timeZone })})` : ""}.
              </p>
              {brief.answers.length > 0 && (
                <table className="pdf-table">
                  <thead><tr><th>Question</th><th>Recorded answer</th><th>Status</th></tr></thead>
                  <tbody>
                    {brief.answers.map((a) => (
                      <tr key={a.question}>
                        <td>{a.label}</td>
                        <td>{a.answer}{a.clarification ? ` (${a.clarification})` : ""}</td>
                        <td>{a.status === "reviewed" ? `Reviewed${a.reviewedAt ? ` ${formatTimestampDate(a.reviewedAt, { timeZone: props.timeZone })}` : ""}` : a.status === "review_stale" ? "Changed since review" : "Recorded, not reviewed"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </>
          ) : (
            <p className="pdf-text">Approved before the client brief existed. {client.investmentObjective ? `Earlier profile objective: ${client.investmentObjective}.` : "No objective was recorded."}</p>
          )}
          <p className="pdf-text" data-testid="trace-goal">
            Shown to the client as: {story.goal.source === "none" ? "goals not recorded" : `${story.goal.source === "earlier_profile" ? "earlier profile, " : ""}${story.goal.objectives ?? ""}${story.goal.timeHorizon ? `; time horizon ${story.goal.timeHorizon}` : ""}`}.
          </p>

          <h3 style={h3}>The decision</h3>
          <p className="pdf-text" data-testid="trace-outcome">
            {story.outcome === "keep_current"
              ? `Keep current: ${keep.length} approved Keep current recommendation${keep.length === 1 ? "" : "s"}, and no other approved action changes a holding (checked on the version's frozen holdings).`
              : story.outcome === "change"
                ? `Change: ${actions.length} approved action${actions.length === 1 ? "" : "s"}, changing ${lines} holding line${lines === 1 ? "" : "s"} (cash lines included)${owedLines > 0 ? ` and ${owedLines} amount${owedLines === 1 ? "" : "s"} owed` : ""}${flat > 0 ? `; ${flat} of them leave${flat === 1 ? "s" : ""} the modeled values unchanged` : ""}.`
                : story.outcome === "no_modeled_change"
                  ? `No modeled change: ${actions.length} approved action${actions.length === 1 ? "" : "s"}, and none changes a holding's modeled value (checked on the version's frozen holdings).`
                  : "No approved action changes a holding."}
          </p>
          {keep.map((r) => (
            <div className="pdf-rec" key={r.id} data-testid="trace-keep">
              <h4>{r.title}</h4>
              <p className="pdf-text">Reason: {sentence(r.rationale, "none recorded")}</p>
              <p className="pdf-text">Prepared by: {originLabel(r).label}. In the client PDF: {r.includeInPdf ? "yes" : "no (listed here only)"}.</p>
            </div>
          ))}
          {actions.map((r, idx) => {
            const h = holdings.find((x) => x.id === r.relatedHoldingId);
            const effect = effectOf(r);
            const m = effect?.standalone?.position;
            const prov = h ? valueProvenance(h) : null;
            const acct = accountOf(h?.accountId ?? r.relatedAccountId ?? r.destination?.accountId);
            const treatment = acct ? taxTreatmentStatus(acct) : null;
            const basis = h ? costBasisStatus(h) : null;
            return (
              <div className="pdf-rec" key={r.id} data-testid="trace-action">
                <h4>{idx + 1}. {r.title}</h4>
                <p className="pdf-text">
                  Type {r.type.replace(/_/g, " ")}; amount {describeAmounts(r, fx) ?? (r.actionAmount != null ? (r.actionAmountUnit === "percent" ? `${r.actionAmount}%` : formatCurrency(r.actionAmount, r.currency)) : "none (advisory)")}.
                  {m && effect?.holding ? ` Effect on its own: ${effect.holding.name} ${fromTo(m.before, m.after, pdfMoney, "not valued")}.` : ""}
                  {effect?.funding ? ` ${sentence(describeFunding(effect.funding, reportingCurrency, "words"), "")}` : ""}
                </p>
                <p className="pdf-text">Prepared by: {originLabel(r).label}. Prose in the client PDF: {r.includeInPdf ? "yes" : "no (its effect is still shown to the client)"}.</p>
                <p className="pdf-text">Rationale: {sentence(r.rationale, "none recorded")}</p>
                {/* UI polish PR 4 (8g), release candidate: Claude's held sentences, always as written, with what became of each:
                    left out of the client proposal while their figure is still stated, corrected by the advisor, or printed
                    because the advisor confirmed the figure's source. */}
                {(() => {
                  const outcomes = heldOutcomes(claudeWords(r), r);
                  const of = (o: string) => outcomes.filter((x) => x.outcome === o).map((x) => x.sentence).join(" ");
                  return (
                    <>
                      {of("held") && (
                        <p className="pdf-text" data-testid="pdf-held-sentences">
                          Not in the client proposal (a figure Stratovell couldn&apos;t match): {of("held")}
                        </p>
                      )}
                      {of("corrected") && (
                        <p className="pdf-text" data-testid="pdf-held-corrected">
                          Corrected by the advisor (Claude&apos;s original, with a figure Stratovell couldn&apos;t match): {of("corrected")}
                        </p>
                      )}
                      {of("confirmed") && (
                        <p className="pdf-text" data-testid="pdf-held-confirmed">
                          Source confirmed by the advisor (Claude&apos;s original, with a figure Stratovell couldn&apos;t match): {of("confirmed")}
                        </p>
                      )}
                    </>
                  );
                })()}
                {r.clientBenefit && <p className="pdf-text">Client benefit: {sentence(r.clientBenefit, "")}</p>}
                {r.riskTradeoff && <p className="pdf-text">Risk or tradeoff: {sentence(r.riskTradeoff, "")}</p>}
                {r.taxNote && <p className="pdf-text">Tax note: {sentence(r.taxNote, "")}</p>}
                {r.complianceNote && <p className="pdf-text">Compliance note (internal): {sentence(r.complianceNote, "")}</p>}
                {r.implementationStep && <p className="pdf-text">Implementation step (internal): {sentence(r.implementationStep, "")}</p>}
                {h && prov && (
                  <p className="pdf-text" data-testid="trace-evidence">
                    Evidence for {h.assetName} in {acct?.name ?? h.accountId}: value used {prov.label}{prov.detail ? ` (${prov.detail})` : ""}, {prov.date ? `dated ${formatCalendarDate(prov.date)}` : "undated"}; review status {prov.review}.
                    {" "}Cost basis: {basis?.status === "recorded" && basis.amount != null ? formatCurrency(basis.amount, basis.currency) : basis?.status === "unknown" ? "recorded as unknown" : "not recorded"}.
                    {" "}Account tax treatment: {treatment?.status === "recorded" && treatment.value ? TAX_TREATMENT_LABEL[treatment.value] : treatment?.status === "unknown" ? "recorded as unknown" : "not recorded"}.
                    {" "}{fxEvidence(h)}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      </PageWrap>
    );
    pages.push(
      <PageWrap key="open" title="Unresolved Items" eyebrow="R2">
        <div data-section="record-open">
          <h3 style={{ ...h3, marginTop: 0 }}>Readiness, rerun on the frozen inputs</h3>
          <p className="pdf-text" data-testid="record-readiness">
            {snap.readiness.length - failing.length} of {snap.readiness.length} checks pass{failing.length ? `; not passing: ${failing.map((c) => `${c.label}${c.detail ? ` (${c.detail})` : ""}`).join("; ")}.` : "."}
          </p>
          <h3 style={h3}>Open items</h3>
          <ul className="pdf-text" style={{ paddingLeft: 18 }} data-testid="record-open-items">
            {unvalued.map((h) => <li key={h.id}>{h.assetName}: not valued in {reportingCurrency}.</li>)}
            {issues.map((i) => <li key={`${i.documentId}_${i.kind}`}>{describeImportIssue(i)}.</li>)}
            {brief?.notDiscussed.length ? <li>Not discussed with the client: {brief.notDiscussed.map((q) => q.label).join(", ")}.</li> : null}
            {brief?.conflicts.map((c) => <li key={c}>Possible conflict: {c}</li>)}
            {brief?.missingDetails.map((c) => <li key={c}>Missing detail: {c}</li>)}
            {unvalued.length + issues.length + (brief ? brief.notDiscussed.length + brief.conflicts.length + brief.missingDetails.length : 0) === 0 && <li>None recorded.</li>}
          </ul>
          <h3 style={h3}>What the client PDF shows and withholds</h3>
          {/* The client PDF this version actually issues: a version approved before the delivery layout reprints its own (earlier) layout. */}
          {storyLayout ? (
            <p className="pdf-text" data-testid="record-withheld">
              The client PDF issued from version {snap.version} opens with Your Proposal (the goal, {story.outcome === "keep_current" ? "what stays the same" : story.outcome === "no_modeled_change" ? "the approved actions, which leave the modeled allocation unchanged," : "what changes"} and why), then the portfolio, recommendation, risk, tax, data-source, assumption and disclosure pages, and prints this version&apos;s fingerprint on its cover.
              {" "}It doesn&apos;t include the approval note, compliance notes, implementation steps, where each action came from, this readiness detail, or the Reviewed Package and Compliance Checklist that follow here.
              {story.leftOut > 0 ? ` Actions left out of the client PDF (${story.leftOut}) aren't named there; their effects are in its figures.` : ""}
            </p>
          ) : (
            <p className="pdf-text" data-testid="record-withheld">
              The client PDF issued from version {snap.version} uses the layout in force when it was approved: it has no Your Proposal page, and it includes{" "}
              {[snap.note?.trim() ? "the approval note" : null, "the Reviewed Package (with its readiness summary and approved actions)", enabled("appendix_compliance") ? "the Compliance Checklist" : null].filter(Boolean).join(", ").replace(/, ([^,]*)$/, " and $1")}
              , alongside the portfolio, recommendation, risk, tax, data-source, assumption and disclosure pages, and prints this version&apos;s fingerprint on its cover.
              {" "}It doesn&apos;t include compliance notes, implementation steps or where each action came from.
            </p>
          )}
        </div>
      </PageWrap>
    );
  }

  // ---------- ADVISOR RECORD, PR 7: Claude's reasoning and the exposure, for a version approved with the evidence layout ----------
  if (snap && isRecord && evidenceLayout) {
    const reasoning = recordReasoning(
      {
        client,
        advisor,
        accounts,
        holdings: props.holdings,
        fxRates,
        recommendations,
        disclosures,
        sourceDocuments: props.sourceDocuments ?? [],
        fxConfirmation: props.fxConfirmation ?? null,
        classifications: props.classifications ?? [],
        scopeAccountIds: snap.scopeAccountIds,
        approvedAt: snap.approvedAt,
      },
      proposedRecs
    );
    const joined = (xs: string[], none: string) => (xs.length ? xs.join("; ") : none);
    pages.push(
      <PageWrap key="reasoning" title="Claude's Reasoning and Evidence" eyebrow="R3">
        <div data-section="record-reasoning" data-record-layout="evidence-v1">
          {reasoning.length === 0 ? (
            <p className="pdf-text">No approved recommendation in version {snap.version} is an allocation strategy prepared by Claude.</p>
          ) : (
            <p className="pdf-text">
              Claude prepared {reasoning.length === 1 ? "this strategy" : "these strategies"} and the advisor approved {reasoning.length === 1 ? "it" : "them"} in version {snap.version}. Cited evidence is named from the facts recorded in this version; a fact that changed after Claude cited it says so. Everything labelled as Claude&apos;s is Claude&apos;s own reasoning: it is not a recorded fact.
            </p>
          )}
          {reasoning.map((x, i) => (
            <div className="pdf-rec" key={i} data-testid="record-strategy">
              <h4>{x.title}</h4>
              <p className="pdf-text">{x.rationale}</p>
              <dl className="pdf-kv" style={{ marginTop: 6 }}>
                <dt>Rests on</dt>
                <dd>{x.cited ? joined(x.basis.map((b) => `${b.name}: ${b.supports}`), "No client answer cited") : "Prepared before Claude cited evidence by reference"}</dd>
                {x.alternative && (
                  <>
                    <dt>Considered instead</dt>
                    <dd>{x.alternative}</dd>
                  </>
                )}
                <dt>Claude is unsure of</dt>
                <dd>{x.uncertainties.length ? x.uncertainties.join(" ") : "Nothing stated"}</dd>
              </dl>
              {x.groups.map((g, gi) => (
                <div key={gi} style={{ marginTop: 8 }} data-testid="record-group">
                  <p className="pdf-text">
                    <strong>{joined(g.actions, "")}</strong>
                  </p>
                  <dl className="pdf-kv">
                    <dt>Cited evidence</dt>
                    <dd>{joined(g.evidence, "None cited")}</dd>
                    {g.objective && (
                      <>
                        <dt>Serves</dt>
                        <dd>{g.objective}</dd>
                      </>
                    )}
                    {g.assumptions.length > 0 && (
                      <>
                        <dt>Claude assumed</dt>
                        <dd>{g.assumptions.join(" ")}</dd>
                      </>
                    )}
                    {g.judgement && (
                      <>
                        <dt>Claude&apos;s judgment</dt>
                        <dd>{g.judgement}</dd>
                      </>
                    )}
                    {g.tradeOffs && (
                      <>
                        <dt>Claude&apos;s trade-off</dt>
                        <dd>{g.tradeOffs}</dd>
                      </>
                    )}
                    {g.unresolved.length > 0 && (
                      <>
                        <dt>Claude named as open</dt>
                        <dd>{joined(g.unresolved, "")}</dd>
                      </>
                    )}
                  </dl>
                </div>
              ))}
              {x.notInVersion > 0 && (
                <p className="pdf-text" style={{ marginTop: 6 }}>
                  {x.notInVersion === 1 ? "One other group" : `${x.notInVersion} other groups`} Claude proposed with this strategy {x.notInVersion === 1 ? "isn't" : "aren't"} in this version.
                </p>
              )}
            </div>
          ))}
        </div>
      </PageWrap>
    );

    // Exposure from the version's own desk and frozen classifications: the engine the Exposure section uses.
    const exposure = desk ? evaluateExposure({ desk, holdings: props.holdings, classifications: props.classifications ?? [], recommendations: props.recommendations }) : null;
    // PR 8: one wording for a version's exposure, shared with Deliver's in-app view.
    const pct = exposurePct;
    const pts = exposurePts;
    const basisOf = bucketBasisText;
    const coverageOf = (d: ExposureDimension): string => (exposure ? exposureCoverageText(exposure, d) : "");
    pages.push(
      <PageWrap key="exposure" title="Exposure" eyebrow="R4">
        <div data-section="record-exposure" data-record-layout="evidence-v1">
          {exposure ? (
            <>
              <p className="pdf-text">
                The investment scope ({desk!.scope.accounts.map((a) => a.name).join(", ") || "no account"}) today and with the approved actions, from this version&apos;s frozen holdings and classifications. Percent of its valued holdings; a holding no source classifies is shown as not available, never counted as zero.
                {exposure.unvalued.length > 0 ? ` Not valued, so in no bucket: ${exposure.unvalued.map((u) => u.name).join(", ")}.` : ""}
              </p>
              {exposureDimensionsShown(exposure).map((d) => (
                <div key={d} data-testid={`record-exposure-${d}`}>
                  <h3 style={h3}>{exposureDimensionTitle(exposure, d)}</h3>
                  <p className="pdf-text">
                    {coverageOf(d)} {exposureDimensionNote(exposure, d)}
                  </p>
                  <table className="pdf-table">
                    <thead>
                      <tr>
                        <th>{exposureDimensionTitle(exposure, d)}</th>
                        <th>Today</th>
                        <th>Proposed</th>
                        <th>Change</th>
                        <th>Basis</th>
                      </tr>
                    </thead>
                    <tbody>
                      {exposure.dimensions[d].buckets.map((b) => (
                        <tr key={b.id}>
                          <td>{b.label}</td>
                          <td>{pct(b.currentPct)}</td>
                          <td>{pct(b.proposedPct)}</td>
                          <td>{pts(b.deltaPts)}</td>
                          <td>{basisOf(b)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ))}
              <p className="pdf-text" style={{ marginTop: 8 }}>
                {exposureOmittedText(exposure) ? `${exposureOmittedText(exposure)} ` : ""}
                {exposure.sources.length > 0
                  ? `Classification sources: ${exposure.sources.map((x) => `${x.label}${x.asOf ? ` (as of ${formatCalendarDate(x.asOf.slice(0, 10))})` : ""}`).join("; ")}.`
                  : "No classification source was used: no holding in this version has a verified or advisor-entered classification."}
              </p>
            </>
          ) : null}
        </div>
      </PageWrap>
    );
  }

  // ---------- REVIEWED PACKAGE (D3: an approved version) ----------
  // Always present for a version, whatever the section toggles: the version's
  // identity and basis, and every approved action that changes the numbers,
  // in saved order, even one whose prose is left out.
  if (snap && (isRecord || !storyLayout)) {
    const scopeNames = snap.scopeAccountIds == null ? "Every investment account" : snap.scopeAccountIds.map((id) => accounts.find((a) => a.id === id)?.name ?? id).join(", ") || "None";
    const reserves = reserveStatus(proposedHoldings, accounts);
    // An approved action on an account outside the scope changes household context, not the scoped figures.
    const actionAccount = (r: Recommendation) => r.destination?.accountId ?? holdings.find((h) => h.id === r.relatedHoldingId)?.accountId ?? r.relatedAccountId;
    const notApplied = (r: Recommendation) =>
      proposed.blocked.find((b) => b.recommendationIds.includes(r.id))?.reason ??
      (unconverted.some((u) => u.recommendationId === r.id) ? "Not applied: exchange rate missing" : null) ??
      (inScope && actionAccount(r) && !inScope.has(actionAccount(r)!) ? "Applied outside the investment scope (household context; not in the scoped figures)" : null);
    const money = (v: number | null) => (v == null ? `Not valued in ${reportingCurrency}` : formatCurrency(v, reportingCurrency, { compact: true }));
    const passed = snap.readiness.filter((c) => c.passed).length;
    pages.push(
      <PageWrap key="package" title="Reviewed Package" eyebrow="00">
        <p className="pdf-text">{snapshotMarker(snap, props.timeZone)}</p>
        <div className="pdf-grid-2" style={{ marginTop: 10 }}>
          <div className="pdf-card">
            <div className="pdf-stat-label">Approved version</div>
            <dl className="pdf-kv" style={{ marginTop: 8 }}>
              <dt>Version</dt><dd>{snap.version}</dd>
              <dt>Approved</dt><dd>{formatDateTime(snap.approvedAt, { timeZone: props.timeZone })}</dd>
              <dt>Approved by</dt><dd>{snap.approvedBy.name || "—"}</dd>
              {snap.note && (<><dt>Note</dt><dd>{snap.note}</dd></>)}
              <dt>Fingerprint</dt><dd>{snap.fingerprint}</dd>
            </dl>
          </div>
          <div className="pdf-card">
            <div className="pdf-stat-label">Scope and basis</div>
            <dl className="pdf-kv" style={{ marginTop: 8 }}>
              <dt>Alternative</dt><dd>{snap.alternativeName}</dd>
              <dt>Scope</dt><dd>{scopeNames}</dd>
              <dt>Model</dt><dd>{pinnedModel ? `${pinnedModel.name} (rev ${pinnedModel.revision})` : props.modelPin ? `${props.modelPin.id} (rev ${props.modelPin.revision})` : "None pinned"}</dd>
              <dt>Values</dt><dd>{snap.inputBasis.values.length} accepted value{snap.inputBasis.values.length === 1 ? "" : "s"} in {snap.inputBasis.reportingCurrency}; input basis {snap.inputBasis.fingerprint}</dd>
              <dt>Exchange rates</dt>
              <dd>{snap.inputBasis.rates.length === 0 ? "None used" : snap.inputBasis.rates.map((r) => `${r.base}/${r.quote} ${r.rate} (${r.source}, ${utcDate(r.asOf)})`).join("; ")}</dd>
            </dl>
          </div>
        </div>
        {desk && (
          <>
            <h3 style={{ fontFamily: "Georgia, serif", fontSize: "13pt", margin: "18pt 0 6pt" }}>Investment scope and household context</h3>
            <table className="pdf-table">
              <thead>
                <tr>
                  <th>Account or line</th>
                  <th className="right">Current value</th>
                  <th>Role in this document</th>
                </tr>
              </thead>
              <tbody>
                {desk.scope.accounts.map((a) => (
                  <tr key={`s_${a.id}`}>
                    <td>{a.name}</td>
                    <td className="right">{money(a.current)}</td>
                    <td>Investment scope: in every allocation, exposure, cost and income figure</td>
                  </tr>
                ))}
                {desk.context.accounts.map((a) => (
                  <tr key={`c_${a.id}`}>
                    <td>{a.name}</td>
                    <td className="right">{money(a.value)}</td>
                    <td>Household context outside the investment scope</td>
                  </tr>
                ))}
                {desk.liabilities.lines.map((l) => (
                  <tr key={`l_${l.id}`}>
                    <td>{l.name}</td>
                    <td className="right">{money(l.value)}</td>
                    <td>Liability ({l.accountName}): household context</td>
                  </tr>
                ))}
                {desk.unvaluedOutside.filter((u) => !u.liability).map((u) => (
                  <tr key={`u_${u.id}`}>
                    <td>{u.name}</td>
                    <td className="right">{money(null)}</td>
                    <td>Household context ({u.accountName}); left out of the context total</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="pdf-text" style={{ marginTop: 8 }}>
              Household context outside the investment scope: {money(desk.context.total)} of other assets and {money(desk.liabilities.total)} of liabilities (valued items only). They are shown for context and are not included in any allocation weight, exposure, cost or income figure in this document. Readiness, valuation and exchange-rate checks cover the whole household.
            </p>
          </>
        )}
        <h3 style={{ fontFamily: "Georgia, serif", fontSize: "13pt", margin: "18pt 0 6pt" }}>Approved actions, in order</h3>
        {proposedRecs.length === 0 ? (
          <p className="pdf-text">No approved actions.</p>
        ) : (
          <table className="pdf-table">
            <thead>
              <tr>
                <th>#</th>
                <th>Action</th>
                <th>Amount</th>
                <th>Effect</th>
                <th>Prose in document</th>
              </tr>
            </thead>
            <tbody>
              {proposedRecs.map((r, idx) => (
                <tr key={r.id}>
                  <td>{idx + 1}</td>
                  <td>
                    <div>{r.title}</div>
                    <div className="pdf-source-tag">{r.rationale}</div>
                  </td>
                  <td>{describeAmounts(r, fx) ?? (r.actionAmount != null ? (r.actionAmountUnit === "percent" ? `${r.actionAmount}%` : formatCurrency(r.actionAmount, r.currency)) : "Advisory (no amount)")}</td>
                  <td>{notApplied(r) ?? "Applied"}</td>
                  <td>{r.includeInPdf ? "Included" : "Not included (listed here only)"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <h3 style={{ fontFamily: "Georgia, serif", fontSize: "13pt", margin: "18pt 0 6pt" }}>Funding and reserves</h3>
        {reserves.length === 0 ? (
          <p className="pdf-text">No account has an eligible-cash rule.</p>
        ) : (
          <ul style={{ paddingLeft: 18, fontSize: "9.5pt", lineHeight: 1.6 }}>
            {reserves.map((r) => (
              <li key={r.accountId}>
                {r.accountName}: eligible cash {r.cashName ?? r.cashHoldingId}, reserve {r.reserveCurrency ? formatCurrency(r.reserve, r.reserveCurrency) : `${r.reserve} (currency unknown)`};
                {" "}after the approved actions {r.available == null || !r.currency ? "unknown" : formatCurrency(r.available, r.currency)}{r.breached ? " (below the reserve)" : ""}.
              </li>
            ))}
          </ul>
        )}
        <p className="pdf-text" style={{ marginTop: 10 }}>
          Readiness checks, rerun on this version&apos;s frozen inputs when this document was viewed or exported: {passed} of {snap.readiness.length} pass{passed === snap.readiness.length ? "." : `; not passing: ${snap.readiness.filter((c) => !c.passed).map((c) => c.label).join("; ")}.`}
        </p>
        <p className="pdf-text">
          This version is a local Stratovell record: later edits to the workspace or library don&apos;t change it, and a changed proposal needs a new approved version. It is not a tamper-proof record, and it records no client acknowledgement or implementation.
        </p>
      </PageWrap>
    );
  }

  // ---------- EXECUTIVE SUMMARY ----------
  if (!isRecord && (enabled("executive_summary"))) {
    pages.push(
      <PageWrap key="exec" title="Executive Summary" eyebrow="01">
        {proposal.notes && (
          <div className="pdf-summary-box">{proposal.notes}</div>
        )}
        {unvaluedNote && (
          <div className="pdf-card pdf-avoid-break" style={{ marginBottom: 14, borderColor: "#9B2C2C" }}>
            <div className="pdf-stat-label" style={{ color: "#7A2222" }}>Valuation incomplete: {coverageLabel(nw)}</div>
            <p className="pdf-text" style={{ marginTop: 6 }}>
              {unvaluedNote} Totals, charts and percentages in this proposal cover valued holdings only, and no portfolio-wide
              conclusions are drawn until every holding is valued.
            </p>
          </div>
        )}
        <div className="pdf-grid-4" style={{ marginBottom: 18 }}>
          <Stat label={`${netWorthLabel}${valuedOnly}`} value={formatTotal(nw.net, reportingCurrency, { compact: true })} hint="Reporting currency" />
          <Stat label={`${investibleLabel}${valuedOnly}`} value={formatTotal(investibleTotal, reportingCurrency, { compact: true })} hint={nw.complete ? `${investible.length} holdings` : `${investibleTotal.valuedCount} of ${investible.length} holdings valued`} />
          <Stat label={liabilitiesTitle} value={liabilitiesLabel} hint="Mortgage, debt" />
          <Stat label="Data Quality Score" value={`${dq}`} hint={`${approvedRecs.length} advisor recs included`} />
        </div>
        <div className="pdf-grid-2">
          <div className="pdf-card">
            <div className="pdf-stat-label">Allocation by Asset Class{scopeTag}{valuedOnly}</div>
            <div style={{ marginTop: 8 }}>
              <AllocationList rows={allocClass.slice(0, 6)} currency={reportingCurrency} />
            </div>
          </div>
          <div className="pdf-card">
            <div className="pdf-stat-label">Allocation by Currency{scopeTag}{valuedOnly}</div>
            <div style={{ marginTop: 8 }}>
              <AllocationList rows={allocCurrency.slice(0, 6)} currency={reportingCurrency} />
            </div>
          </div>
        </div>

        <h3 style={{ fontFamily: "Georgia, serif", fontSize: "13pt", margin: "22pt 0 8pt" }}>Key Findings</h3>
        <ul style={{ paddingLeft: 18, fontSize: "10pt", lineHeight: 1.6 }}>
          <li>
            Reporting currency for this proposal is <strong>{reportingCurrency}</strong>;{" "}
            {fxSources ? `FX conversion uses ${fxSources}.` : noConversion ? "no currency conversion was needed." : "no usable exchange rate is stored for the conversion needed."}
          </li>
          <li>Values used: {describeBasisCounts(basisCounts)}. Each value&apos;s source and recorded date are listed under {titleOf("market_data_sources")}.</li>
          {valueDates && <li>{valueDates}</li>}
          {stale > 0 && <li>{stale} holding(s) have values labelled out of date; update or review them before finalization.</li>}
          {mockCount > 0 && <li>{mockCount} holding(s) currently use mock/fallback values — review before final delivery.</li>}
          <li>{approvedRecs.length} advisor-approved recommendation(s) are included in this proposal.</li>
        </ul>
      </PageWrap>
    );
  }

  // ---------- CLIENT PROFILE ----------
  if (!isRecord && (enabled("client_profile"))) {
    pages.push(
      <PageWrap key="profile" title="Client Profile" eyebrow="02">
        <div className="pdf-grid-2">
          <div className="pdf-card">
            <div className="pdf-stat-label">Client</div>
            <dl className="pdf-kv" style={{ marginTop: 8 }}>
              <dt>Full name</dt><dd>{client.fullName}</dd>
              <dt>Household</dt><dd>{client.householdName ?? "—"}</dd>
              <dt>Country of residence</dt><dd>{client.countryOfResidence}</dd>
              <dt>Tax residency</dt><dd>{client.taxResidency}</dd>
              <dt>Base currency</dt><dd>{client.baseCurrency}</dd>
              <dt>Reporting currency</dt><dd>{client.proposalOutputCurrency}</dd>
              {props.riskAssessment && (
                <>
                  <dt>Overall risk assessment</dt>
                  <dd data-testid="pdf-risk-assessment">
                    {props.riskAssessment.level
                      ? `${LEVEL_WORD[props.riskAssessment.level]}, documented by your advisor (reviewed ${formatTimestampDate(props.riskAssessment.reviewedAt, { timeZone: props.timeZone })})`
                      : "Not assessed"}
                  </dd>
                </>
              )}
              {!brief && (
                <>
                  <dt>Risk tolerance</dt><dd style={{ textTransform: "capitalize" }}>{client.riskTolerance}</dd>
                  <dt>Time horizon</dt><dd>{client.timeHorizonYears} years</dd>
                  <dt>Liquidity needs</dt><dd style={{ textTransform: "capitalize" }}>{client.liquidityNeeds}</dd>
                  <dt>Income needs</dt><dd style={{ textTransform: "capitalize" }}>{client.incomeNeeds}</dd>
                  <dt>Tax sensitivity</dt><dd style={{ textTransform: "capitalize" }}>{client.taxSensitivity}</dd>
                </>
              )}
            </dl>
          </div>
          <div className="pdf-card">
            <div className="pdf-stat-label">Advisor of Record</div>
            <dl className="pdf-kv" style={{ marginTop: 8 }}>
              <dt>Advisor</dt><dd>{advisor.name}</dd>
              <dt>Firm</dt><dd>{advisor.firmName}</dd>
              <dt>Email</dt><dd>{advisor.email}</dd>
              {advisor.phone && (<><dt>Phone</dt><dd>{advisor.phone}</dd></>)}
              {advisor.jurisdictions && advisor.jurisdictions.length > 0 && (<><dt>Jurisdictions</dt><dd>{advisor.jurisdictions.join(", ")}</dd></>)}
            </dl>
          </div>
        </div>
        {brief ? (
          <ClientBriefSection brief={brief} frozen={!!props.snapshot} client={client} timeZone={props.timeZone} />
        ) : (
          <>
            {client.investmentObjective && (
              <>
                <h3 style={{ fontFamily: "Georgia, serif", fontSize: "13pt", margin: "22pt 0 6pt" }}>Investment Objective</h3>
                <p className="pdf-text">{client.investmentObjective}</p>
              </>
            )}
            {client.specialInstructions && (
              <>
                <h3 style={{ fontFamily: "Georgia, serif", fontSize: "13pt", margin: "16pt 0 6pt" }}>Special Instructions</h3>
                <p className="pdf-text">{client.specialInstructions}</p>
              </>
            )}
          </>
        )}
      </PageWrap>
    );
  }

  // ---------- CURRENT PORTFOLIO ----------
  if (!isRecord && (enabled("current_portfolio"))) {
    pages.push(
      <PageWrap key="current" title="Current Portfolio" eyebrow="03">
        <div className="pdf-grid-3" style={{ marginBottom: 14 }}>
          <Stat label={`${investibleLabel}${valuedOnly}`} value={formatTotal(investibleTotal, reportingCurrency, { compact: true })} hint={`${investible.length} holdings · ${desk ? `${desk.scope.accountIds.length} of ${accounts.length}` : accounts.length} accounts`} />
          <Stat label={liabilitiesTitle} value={liabilitiesLabel} hint="On schedule" />
          <Stat label={`${netWorthLabel}${valuedOnly}`} value={formatTotal(nw.net, reportingCurrency, { compact: true })} hint="Reporting currency" />
        </div>
        <div className="pdf-grid-2">
          <div>
            <div className="pdf-section-eyebrow"><span className="pdf-eyebrow">By Asset Class{scopeTag}</span></div>
            <AllocationList rows={allocClass} currency={reportingCurrency} />
          </div>
          <div>
            <div className="pdf-section-eyebrow"><span className="pdf-eyebrow">By Country{scopeTag}</span></div>
            <AllocationList rows={allocCountry} currency={reportingCurrency} />
          </div>
        </div>
        {exposureFolded && (enabled("currency_exposure") || enabled("country_exposure")) && (
          <div data-section="exposure-notes">
            <p className="pdf-text" style={{ marginTop: 14 }}>
              Every holding is recorded in {reportingCurrency} with country {client.reportingCountry}, so currency and country exposure have no pages of their own.
            </p>
            {enabled("currency_exposure") && <p className="pdf-text">{currencyNote(enabled("country_exposure") ? "" : scopeNote)}</p>}
            {enabled("country_exposure") && <p className="pdf-text">{countryNote(scopeNote)}</p>}
          </div>
        )}
      </PageWrap>
    );
  }

  // ---------- PROPOSED PORTFOLIO ----------
  if (!isRecord && (enabled("proposed_portfolio"))) {
    pages.push(
      <PageWrap key="proposed" title="Proposed Portfolio" eyebrow="04">
        <p className="pdf-text">
          The proposed portfolio reflects the advisor-approved recommendations included in this document. Values shown apply the proposed action amounts to the corresponding current positions; all other holdings are presented unchanged. Implementation timing, tax considerations, and execution remain at the advisor's discretion.
        </p>
        {sleeveNames.length > 0 && (
          <p className="pdf-text">
            Includes {sleeveNames.length} proposed manager/strategy sleeve{sleeveNames.length === 1 ? "" : "s"} ({sleeveNames.join("; ")}). In the allocation charts each is shown at its proposed balance as Other / unclassified; its look-through exposure, where a mix was supplied, and its target, funding, minimum and fees are under Manager and Strategy Sleeves. Manager, strategy, minimum and fee details are advisor-entered and are not a verified offering, appointment or eligibility determination.
          </p>
        )}
        <div className="pdf-grid-2" style={{ marginTop: 12 }}>
          <div className="pdf-card">
            <div className="pdf-stat-label">Recommendations included</div>
            <div className="pdf-stat-value">{approvedRecs.length}</div>
            <div className="pdf-stat-hint">Approved for client deliverable</div>
          </div>
          <div className="pdf-card">
            <div className="pdf-stat-label">Pending advisor review</div>
            <div className="pdf-stat-value">{remainingRecs.length}</div>
            <div className="pdf-stat-hint">Marked for inclusion but not yet approved</div>
          </div>
        </div>
        <h3 style={{ fontFamily: "Georgia, serif", fontSize: "13pt", margin: "22pt 0 6pt" }}>Implementation considerations</h3>
        <ul style={{ paddingLeft: 18, fontSize: "10pt", lineHeight: 1.6 }}>
          <li>Coordinate trade execution with custodian-specific fee, tax-lot, and settlement constraints.</li>
          {topics.taxLossHarvest && <li>Where applicable, sequence taxable events to align with the household's tax-loss harvesting calendar.</li>}
          {topics.crossBorder && <li>Confirm cross-border tax and reporting implications for non-US holdings.</li>}
        </ul>
      </PageWrap>
    );
  }

  // ---------- MANAGER AND STRATEGY SLEEVES (D2a) ----------
  if (!isRecord && (enabled("proposed_portfolio") && sleeveRows.length > 0)) {
    pages.push(
      <PageWrap key="sleeves" title="Manager and Strategy Sleeves" eyebrow="04b">
        <p className="pdf-text">
          {pinnedModel
            ? `Pinned model: ${pinnedModel.name} (rev ${pinnedModel.revision}). Targets are the model's weights on the account's value before any action; funded amounts are what the approved actions commit.`
            : "No model is pinned, so no sleeve has a model target; funded amounts are what the approved actions commit."}{" "}
          Amounts are in each sleeve&apos;s own currency.
        </p>
        <table className="pdf-table" style={{ marginTop: 8 }}>
          <thead>
            <tr>
              <th>Sleeve</th>
              <th className="right">Target</th>
              <th className="right">Funded</th>
              <th>Minimum</th>
              <th>Fees (supplied)</th>
            </tr>
          </thead>
          <tbody>
            {sleeveRows.map((r) => (
              <tr key={r.id}>
                <td>
                  <div>{r.label}</div>
                  <div className="pdf-source-tag">{r.account}</div>
                </td>
                <td className="right">{r.target ? `${formatCurrency(r.target.amount, r.currency)} (${formatPercent(r.target.weight, 1)})` : "No model target"}</td>
                <td className="right">{r.blocked ? `Not funded: ${r.blocked}` : formatCurrency(r.funded, r.currency)}</td>
                <td>
                  {r.minimum.kind === "met"
                    ? `Met (${formatCurrency(r.minimum.minimum, r.currency)})`
                    : r.minimum.kind === "below"
                    ? `Below (${formatCurrency(r.minimum.minimum, r.currency)})`
                    : r.review
                    ? `Not supplied; advisor review recorded: ${r.review}`
                    : "Not supplied; not reviewed"}
                </td>
                <td>{r.fees}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <h3 style={{ fontFamily: "Georgia, serif", fontSize: "13pt", margin: "18pt 0 6pt" }}>Look-through exposure of the proposed assets{scopeTag}</h3>
        <table className="pdf-table">
          <thead>
            <tr>
              <th>Asset class</th>
              <th className="right">Share</th>
              <th className="right">{reportingCurrency}</th>
            </tr>
          </thead>
          <tbody>
            {exposure.rows.map((r) => (
              <tr key={r.assetClass}>
                <td>{ASSET_CLASS_LABELS[r.assetClass] ?? r.assetClass}</td>
                <td className="right">{formatPercent(r.pct, 1)}</td>
                <td className="right">{formatCurrency(r.value, reportingCurrency, { compact: true })}</td>
              </tr>
            ))}
            {exposure.unknown.value > 0 && (
              <tr>
                <td>Unknown ({exposure.unknown.sleeves} sleeve{exposure.unknown.sleeves === 1 ? "" : "s"} with no supplied mix)</td>
                <td className="right">{formatPercent(exposure.unknown.pct, 1)}</td>
                <td className="right">{formatCurrency(exposure.unknown.value, reportingCurrency, { compact: true })}</td>
              </tr>
            )}
          </tbody>
        </table>
        <p className="pdf-text" style={{ marginTop: 8 }}>
          Coverage: {formatPercent(100 - exposure.unknown.pct, 1)} of the proposed {desk ? "investment-scope " : ""}value has a known asset class (direct holdings, or a sleeve&apos;s supplied mix); the rest is shown as Unknown and is not spread across the known classes. Mixes are advisor-entered as of their stated dates, not verified holdings, and fees are listed as supplied, not added together or compared.
        </p>
      </PageWrap>
    );
  }

  // ---------- RECOMMENDATIONS ----------
  // UI polish PR 3 (wording marker): a group's reason is printed on its first trade only, each trade of a group says
  // which it is carried out with, and a planned withdrawal recorded in the brief is stated apart from the trades' cash.
  const recReason = (r: Recommendation, idx: number): string | null => {
    const why = clientProse(r.rationale, r);
    const group = groupKey(r);
    if (!why || (group && approvedRecs.slice(0, idx).some((x) => groupKey(x) === group && clientProse(x.rationale, x) === why))) return null;
    return why;
  };
  const carriedWith = (r: Recommendation): string | null => {
    const group = groupKey(r);
    const others = group ? approvedRecs.flatMap((x, i) => (x.id !== r.id && groupKey(x) === group ? [i + 1] : [])) : [];
    if (others.length === 0) return null;
    const list = others.length === 1 ? `recommendation ${others[0]}` : `recommendations ${others.slice(0, -1).join(", ")} and ${others[others.length - 1]}`;
    return `Carried out together with ${list}.`;
  };
  const recsWithdrawal = (() => {
    const withdrawal = wording ? plannedWithdrawal(brief) : null;
    if (!withdrawal) return null;
    const movesCash = approvedRecs.some((r) => {
      const f = effectOf(r)?.funding;
      return !!f && f.status !== "none";
    });
    return movesCash ? withdrawalApart(withdrawal) : null;
  })();
  if (!isRecord && (enabled("recommendations"))) {
    pages.push(
      <PageWrap key="recs" title="Advisor Recommendations" eyebrow="05">
        {approvedRecs.length === 0 && (
          <p className="pdf-text">No advisor-approved recommendations are included in this proposal.</p>
        )}
        {/* Recommendation builder: a reasoned Keep current with no approved change beside it is stated first. */}
        {noChange && (
          <div className="pdf-rec" data-testid="pdf-no-change">
            <h4>No changes are recommended</h4>
            {approvedRecs.filter(isKeepCurrent).map((r) =>
              wording ? (
                <p className="pdf-text" key={r.id}>
                  {(() => {
                    const why = clientProse(r.rationale, r);
                    return why ? `The advisor recommends keeping the current holdings: ${why}` : "The advisor recommends keeping the current holdings.";
                  })()}
                </p>
              ) : (
                <p className="pdf-text" key={r.id}>
                  The advisor recommends keeping the current holdings: {r.rationale.trim()}
                </p>
              )
            )}
          </div>
        )}
        {/* UI polish PR 3: a planned withdrawal is its own need, stated once beside the trades' cash, never combined with it. */}
        {recsWithdrawal && (
          // Kept with the first recommendation it explains, as the section heading is (`.pdf-headerline`).
          <p className="pdf-text" data-testid="pdf-withdrawal-apart" style={{ breakInside: "avoid", pageBreakInside: "avoid", breakAfter: "avoid", pageBreakAfter: "avoid" }}>
            {recsWithdrawal}
          </p>
        )}
        {approvedRecs.map((r, idx) => (
          <div className="pdf-rec" key={r.id}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
              <h4>{idx + 1}. {wording ? clientHeading(r) : r.title}</h4>
              <span className={`pdf-pill ${r.priority === "high" ? "warn" : r.priority === "medium" ? "navy" : "neutral"}`}>{r.priority} priority</span>
            </div>
            {wording ? (
              <>
                {recReason(r, idx) && <p className="pdf-text">{recReason(r, idx)}</p>}
                {carriedWith(r) && <p className="pdf-text">{carriedWith(r)}</p>}
              </>
            ) : (
              <p className="pdf-text">{r.rationale}</p>
            )}
            {/* #119: an allocation strategy beside what the approved actions achieve (the shared evaluator over its scope); never a target shown as achieved. */}
            {r.allocationStrategy &&
              (() => {
                const st = r.allocationStrategy;
                const result = evaluateDesk({
                  holdings,
                  accounts,
                  recommendations: proposedRecs,
                  draft: { id: `strategy_${r.id}`, name: "", scopeAccountIds: st.basis.scopeAccountIds, memberIds: [], targets: {}, inputBasis: null, createdAt: "", updatedAt: "" },
                  fx,
                  view: "approved",
                  evaluator: props.evaluator,
                });
                const pctText = (n: number) => `${n.toFixed(1)}%`;
                // Review finding 4: the strategy is compared on its own saved scope, named here, never on a different denominator.
                const scopeNames = result.scope.accounts.map((x) => x.name).join(", ");
                return (
                  <div style={{ marginTop: 6 }}>
                    <p className="pdf-text">
                      <strong>{st.outcome === "maintain" ? "Maintain the current mix" : "Proposed mix"} (a strategy judgment approved by the advisor)</strong>
                    </p>
                    <table className="pdf-table">
                      <thead>
                        <tr>
                          <th>Asset class</th>
                          <th>When proposed</th>
                          <th>Proposed mix</th>
                          <th>Result of approved actions</th>
                          <th>Not reached</th>
                        </tr>
                      </thead>
                      <tbody>
                        {strategyResultRows(st, result.rows).map((x) => (
                          <tr key={x.assetClass}>
                            <td>{x.label}</td>
                            <td>{pctText(x.whenProposed)}</td>
                            <td>{pctText(x.proposed)}</td>
                            <td>{pctText(x.result)}</td>
                            <td>{x.notImplementedPts === 0 ? "—" : `${Math.abs(x.notImplementedPts).toFixed(1)} pts ${x.notImplementedPts > 0 ? "short of" : "over"} the proposal`}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {st.clientBasis && st.clientBasis.length > 0 && (
                      <ul className="pdf-text" style={{ marginTop: 4, paddingLeft: 16 }}>
                        {st.clientBasis.map((b) => {
                          // A quote is what the client said when the strategy was decided; if the brief this document
                          // presents says something else now, both are shown, never the old answer as current.
                          const now = describeAnswer(client, b.question);
                          return (
                            <li key={b.question}>
                              <strong>{questionLabel(b.question)}:</strong> &ldquo;{b.said}&rdquo;
                              {now == null ? <> (when proposed; the client brief now has no recorded answer)</> : now !== b.said ? <> (when proposed; the client brief now records &ldquo;{now}&rdquo;)</> : null}
                              {wording ? (clientProse(b.supports, r) ? ` — ${clientProse(b.supports, r)}` : "") : <> — {b.supports}</>}
                            </li>
                          );
                        })}
                      </ul>
                    )}
                    {st.reviews && st.reviews.length > 0 && (
                      <p className="pdf-text" style={{ marginTop: 4 }}>
                        Re-reviewed by the advisor on {formatTimestampDate(st.reviews[st.reviews.length - 1].at, { timeZone: props.timeZone })} after facts it was decided on changed: {st.reviews[st.reviews.length - 1].note}
                      </p>
                    )}
                    <p className="pdf-text" style={{ marginTop: 4 }}>
                      Scope of this strategy: {scopeNames || "every investment account"}. Percent of that scope. The result is calculated from the approved actions only; a proposed weight is never shown as achieved.
                      {result.unvalued.length > 0 ? " Some holdings in scope couldn't be valued, so the result covers valued holdings only." : ""}
                    </p>
                  </div>
                );
              })()}
            {/* Recommendation builder: the editor's figures and funding, from the same engine call and text. */}
            {(() => {
              const effect = effectOf(r);
              if (!effect) return null;
              const m = effect.standalone!.position!;
              // In words: the PDF's font has no arrow glyph (PDF_WORDING_AND_IMPORT_NOTE.md).
              const combined = summarizePreview(effect, "words").combined;
              return (
                <div style={{ marginTop: 6 }} data-testid="pdf-rec-effect">
                  <table className="pdf-table">
                    <thead>
                      <tr>
                        <th>{effect.holding?.name ?? "Position"}</th>
                        <th className="right">Current value</th>
                        <th className="right">Proposed value</th>
                        <th className="right">Net change</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr>
                        <td>{effect.holding?.accountName}</td>
                        <td className="right">{pdfMoney(m.before)}</td>
                        <td className="right">{pdfMoney(m.after)}</td>
                        <td className="right">
                          {signedMoney(m.change, reportingCurrency)} ({signedPct(m.pctChange)})
                        </td>
                      </tr>
                    </tbody>
                  </table>
                  {effect.funding &&
                    (wording ? (
                      describeClientFunding(effect.funding, reportingCurrency, "words") && <p className="pdf-text" style={{ marginTop: 4 }}>{describeClientFunding(effect.funding, reportingCurrency, "words")}</p>
                    ) : (
                      <p className="pdf-text" style={{ marginTop: 4 }}>{describeFunding(effect.funding, reportingCurrency, "words")}</p>
                    ))}
                  {combined && <p className="pdf-text" style={{ marginTop: 2 }}>{combined}</p>}
                </div>
              );
            })()}
            {/* Entered in another currency: the amount, its converted value and the rate used. */}
            {(() => {
              const amounts = describeAmounts(r, fx);
              return amounts ? <p className="pdf-text" style={{ marginTop: 4 }}>Amount: {amounts}.</p> : null;
            })()}
            <div className="pdf-grid-3" style={{ marginTop: 6 }}>
              {(wording ? clientProse(r.clientBenefit, r) : r.clientBenefit) && <KvBlock label="Client benefit" value={(wording ? clientProse(r.clientBenefit, r) : r.clientBenefit)!} />}
              {(wording ? clientProse(r.riskTradeoff, r) : r.riskTradeoff) && <KvBlock label="Risk / tradeoff" value={(wording ? clientProse(r.riskTradeoff, r) : r.riskTradeoff)!} />}
              {(wording ? clientProse(r.taxNote, r) : r.taxNote) && <KvBlock label="Tax note" value={(wording ? clientProse(r.taxNote, r) : r.taxNote)!} />}
            </div>
            <div className="meta">
              <span className="pdf-pill navy">{r.type.replace(/_/g, " ")}</span>
              <span style={{ marginLeft: 8 }}>Approved by advisor on {formatTimestampDate(r.updatedAt, { timeZone: props.timeZone, month: "numeric" })}</span>
            </div>
          </div>
        ))}
      </PageWrap>
    );
  }

  // ---------- BEFORE / AFTER ALLOCATION ----------
  if (!isRecord && (enabled("before_after_allocation"))) {
    const proposedTotal = valuationTotal(scopeProposed.filter((h) => !h.isLiability));
    // Compute per-asset-class percentage-point shifts between current and proposed.
    const currentByLabel = new Map(allocClass.map((s) => [s.label, s.pct]));
    const proposedByLabel = new Map(allocProposedClass.map((s) => [s.label, s.pct]));
    const allLabels = new Set<string>([...currentByLabel.keys(), ...proposedByLabel.keys()]);
    const deltas = Array.from(allLabels)
      .map((label) => {
        const cur = currentByLabel.get(label) ?? 0;
        const prop = proposedByLabel.get(label) ?? 0;
        return { label, current: cur, proposed: prop, delta: prop - cur };
      })
      .filter((d) => Math.abs(d.delta) >= 0.05) // ignore sub-5bps noise
      .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));
    pages.push(
      <PageWrap key="ba" title="Before / After Allocation" eyebrow="06">
        <p className="pdf-text">
          <strong>Before</strong> is the portfolio today; <strong>After</strong> is the portfolio once the recommendations in
          this proposal are carried out. Line-by-line changes appear in the Recommendations section.
        </p>
        <div className="pdf-grid-2" style={{ marginTop: 12 }}>
          <div className="pdf-card pdf-avoid-break">
            <div className="pdf-ba-head">
              <span className="pdf-ba-tag">Before</span>
              <span className="pdf-ba-title">Current portfolio{scopeTag}</span>
            </div>
            <div className="pdf-stat-value" style={{ fontSize: "16pt", marginTop: 2 }}>
              {formatTotal(investibleTotal, reportingCurrency, { compact: true })}
            </div>
            <div style={{ display: "flex", gap: 16, alignItems: "center", marginTop: 10 }}>
              <PdfPieChart data={allocClass} size={148} />
              <div style={{ flex: 1 }}>
                <PdfPieLegend data={allocClass} />
              </div>
            </div>
            <div style={{ marginTop: 10 }}>
              <AllocationList rows={allocClass} currency={reportingCurrency} />
            </div>
          </div>
          <div className="pdf-card pdf-avoid-break">
            <div className="pdf-ba-head after">
              <span className="pdf-ba-tag">After</span>
              <span className="pdf-ba-title">Proposed portfolio{scopeTag}</span>
            </div>
            <div className="pdf-stat-value" style={{ fontSize: "16pt", marginTop: 2 }}>
              {formatTotal(proposedTotal, reportingCurrency, { compact: true })}
            </div>
            <div style={{ display: "flex", gap: 16, alignItems: "center", marginTop: 10 }}>
              {/* PdfPieChart skips non-positive slices; an unfunded purchase is called out below instead. */}
              <PdfPieChart data={allocProposedClassOrdered} size={148} />
              <div style={{ flex: 1 }}>
                <PdfPieLegend data={allocProposedClassOrdered} />
              </div>
            </div>
            <div style={{ marginTop: 10 }}>
              <AllocationList rows={allocProposedClassOrdered} currency={reportingCurrency} />
            </div>
            <div className="pdf-stat-hint" style={{ marginTop: 8 }}>
              {(() => {
                const notApplied = new Set(unconverted.map((u) => u.recommendationId)).size;
                const applied = proposedRecs.length - notApplied;
                const skipped = notApplied > 0 ? ` ${notApplied} not applied: exchange rate missing (see below).` : "";
                if (proposedRecs.length === 0) return "Approve a recommendation with a linked holding to see its effect on the proposed allocation.";
                if (applied === 0) return `No approved recommendation could be applied.${skipped}`;
                if (deltas.length > 0)
                  return `${applied} approved recommendation${applied === 1 ? "" : "s"} applied. Sales credit cash; purchases debit it.${skipped}`;
                return `Approved recommendations had no allocation impact (advisory-only or net-flat actions).${skipped}`;
              })()}
            </div>
          </div>
        </div>

        {unconverted.length > 0 && (
          <div className="pdf-card pdf-avoid-break" style={{ marginTop: 14, borderColor: "#9B2C2C" }}>
            <div className="pdf-stat-label" style={{ color: "#7A2222" }}>Proposed actions not applied</div>
            <p className="pdf-text" style={{ marginTop: 6 }}>
              {unconverted.length} approved recommendation{unconverted.length === 1 ? " is" : "s are"} not reflected in the
              proposed allocation because no exchange rate is available for{" "}
              {[...new Set(unconverted.map((u) => `${u.currency}/${u.reportingCurrency}`))].join(", ")}.
            </p>
          </div>
        )}

        {cashShortfalls.length > 0 && (
          <div className="pdf-card pdf-avoid-break" style={{ marginTop: 14, borderColor: "#9B2C2C" }}>
            <div className="pdf-stat-label" style={{ color: "#7A2222" }}>Unfunded proposed purchases</div>
            <p className="pdf-text" style={{ marginTop: 6 }}>
              Approved purchases exceed the cash available in{" "}
              {cashShortfalls
                .map((c) => `${c.accountName} (short ${formatCurrency(c.shortfall, reportingCurrency, { compact: true })})`)
                .join(", ")}
              . The proposed cash shown is negative until a funding source is added.
            </p>
          </div>
        )}

        {deltas.length > 0 && (
          <div className="pdf-card pdf-avoid-break" style={{ marginTop: 14 }}>
            <div className="pdf-stat-label">Top allocation shifts</div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: "6pt", marginTop: 8 }}>
              {deltas.slice(0, 8).map((d) => {
                const positive = d.delta > 0;
                return (
                  <span
                    key={d.label}
                    className={`pdf-pill ${positive ? "pos" : "neg"}`}
                    style={{ display: "inline-flex", alignItems: "center", gap: 4 }}
                  >
                    {positive ? "▲" : "▼"} {d.label} {positive ? "+" : "−"}{Math.abs(d.delta).toFixed(1)} pts
                  </span>
                );
              })}
            </div>
            <div className="pdf-stat-hint" style={{ marginTop: 6 }}>
              Percentage-point shift in asset-class weight from Before (current) to After (proposed).
            </div>
          </div>
        )}
      </PageWrap>
    );
  }

  // ---------- CURRENCY EXPOSURE ----------
  if (!isRecord && enabled("currency_exposure") && !exposureFolded) {
    pages.push(
      <PageWrap key="ccy" title="Currency Exposure" eyebrow="07">
        <div className="pdf-grid-2 pdf-avoid-break" style={{ alignItems: "center" }}>
          <div style={{ display: "flex", justifyContent: "center" }}>
            <PdfPieChart data={allocCurrency} size={200} />
          </div>
          <div>
            <PdfPieLegend data={allocCurrency} />
          </div>
        </div>
        <div style={{ marginTop: 14 }}>
          <AllocationList rows={allocCurrency} currency={reportingCurrency} />
        </div>
        <p className="pdf-text" style={{ marginTop: 14 }}>
          {currencyNote(scopeNote)}
        </p>
      </PageWrap>
    );
  }

  // ---------- COUNTRY EXPOSURE ----------
  if (!isRecord && enabled("country_exposure") && !exposureFolded) {
    pages.push(
      <PageWrap key="country" title="Country Exposure" eyebrow="08">
        <div className="pdf-grid-2 pdf-avoid-break" style={{ alignItems: "center" }}>
          <div style={{ display: "flex", justifyContent: "center" }}>
            <PdfPieChart data={allocCountry} size={200} />
          </div>
          <div>
            <PdfPieLegend data={allocCountry} />
          </div>
        </div>
        <div style={{ marginTop: 14 }}>
          <AllocationList rows={allocCountry} currency={reportingCurrency} />
        </div>
        <p className="pdf-text" style={{ marginTop: 14 }}>
          {countryNote(scopeNote)}
        </p>
      </PageWrap>
    );
  }

  // ---------- RISK / LIQUIDITY / FEE / INCOME ----------
  if (!isRecord && (enabled("risk_review") || enabled("liquidity") || enabled("fee_analysis") || enabled("income_analysis"))) {
    const liqRows = summarize(investible, (h) => (h.liquidity ?? "unspecified").replace("_", " "));
    // Only supplied data counts: a holding without an expense ratio or yield
    // isn't treated as zero, and the coverage says how much is described.
    // Only actual manager/strategy sleeves are set aside; an ordinary new investment counts, uncovered.
    const sleeveIds = new Set(sleeveRefsById.keys());
    const costNow = costIncomeCoverage(scopeHoldings, sleeveIds);
    const costProposed = costIncomeCoverage(scopeProposed, sleeveIds);
    const pctText = (v: number) => formatPercent(v, 2);
    const moneyText = (v: number) => formatCurrency(v, reportingCurrency, { compact: true });
    pages.push(
      <PageWrap key="risk" title="Risk, Liquidity, Fees & Income" eyebrow={laterEyebrow(9)}>
        <div className="pdf-grid-2">
          <div>
            <div className="pdf-eyebrow">Liquidity Profile{scopeTag}{valuedOnly}</div>
            <div style={{ marginTop: 8 }}>
              <AllocationList rows={liqRows} currency={reportingCurrency} />
            </div>
          </div>
          <div>
            <div className="pdf-eyebrow">Headline Estimates</div>
            <dl className="pdf-kv" style={{ marginTop: 8 }}>
              <dt>Weighted expense ratio, current{scopeTag}</dt>
              <dd>{describeCoverage(costNow.expense, pctText)}</dd>
              <dt>Weighted expense ratio, proposed{scopeTag}</dt>
              <dd>{describeCoverage(costProposed.expense, pctText)}</dd>
              <dt>Estimated annual income, current{scopeTag}</dt>
              <dd>{describeCoverage(costNow.income, moneyText)}</dd>
              <dt>Estimated annual income, proposed{scopeTag}</dt>
              <dd>{describeCoverage(costProposed.income, moneyText)}</dd>
              <dt>Concentration risk count{scopeTag}</dt>
              <dd>{nw.complete ? valuedInvestible.filter((h) => reportingValue(h)! / Math.max(1, totalInvestible) > 0.08).length : "Not assessed (valuation incomplete)"}</dd>
              {topics.manualValues && (
                <>
                  <dt>Manually valued holdings</dt>
                  <dd>{manualCount}</dd>
                </>
              )}
            </dl>
          </div>
        </div>
        <p className="pdf-text" style={{ marginTop: 14 }}>
          Expense ratios and income use only the yields and expense ratios supplied for each holding, over the share of value stated; holdings without them are not counted as zero, and nothing is extrapolated to them. They are estimates, not realized cash flows, and no saving or forecast is derived.{scopeNote}{costProposed.sleevesExcluded > 0 ? ` The ${costProposed.sleevesExcluded} proposed manager/strategy sleeve${costProposed.sleevesExcluded === 1 ? " is" : "s are"} excluded: their supplied fees are listed under Manager and Strategy Sleeves and are not combined with holding expense ratios.` : ""}
        </p>
      </PageWrap>
    );
  }

  // ---------- TAX & IMPLEMENTATION ----------
  if (!isRecord && (enabled("tax_considerations") || enabled("implementation"))) {
    pages.push(
      <PageWrap key="tax" title="Tax Considerations & Implementation" eyebrow={laterEyebrow(10)}>
        <h3 style={{ fontFamily: "Georgia, serif", fontSize: "13pt", margin: "0 0 6pt" }}>Tax considerations</h3>
        <p className="pdf-text">
          No tax analysis is included in this proposal: it calculates no realized gains, tax costs or after-tax results. The advisor will coordinate implementation with the client's CPA and tax counsel. Items with potential tax impact include realization of capital gains in taxable accounts, asset location reviews between taxable and tax-advantaged accounts, and cross-border tax considerations for non-US holdings.
        </p>
        <h3 style={{ fontFamily: "Georgia, serif", fontSize: "13pt", margin: "18pt 0 6pt" }}>Implementation plan</h3>
        <ol style={{ paddingLeft: 18, fontSize: "10pt", lineHeight: 1.6 }}>
          <li>Advisor confirms engagement scope and obtains written client consent for each in-scope action.</li>
          <li>Trade tickets are placed by the advisor through the client's existing custodian relationships.</li>
          {topics.manualValues && <li>Manually valued holdings are refreshed in coordination with sponsors and counsel.</li>}
          {topics.crossBorder && <li>Cross-border items reviewed with the household&apos;s tax counsel prior to execution.</li>}
          <li>Post-implementation reconciliation: 30, 60, 90 days; annual proposal refresh thereafter.</li>
        </ol>
      </PageWrap>
    );
  }

  // ---------- DATA SOURCES & QUALITY ----------
  if (enabled("data_sources")) {
    pages.push(
      <PageWrap key="data" title="Data Sources & Quality" eyebrow={laterEyebrow(11)}>
        <div className={topics.manualValues ? "pdf-grid-3" : "pdf-grid-2"} style={{ marginBottom: 14 }}>
          <Stat label="Data Quality Score" value={`${dq}`} hint="Portfolio aggregate" />
          {topics.manualValues && <Stat label="Manually Valued" value={String(manualCount)} hint="Of total holdings" />}
          <Stat label="Mock / Fallback" value={String(mockCount)} hint="Should be replaced before delivery" />
        </div>
        <table className="pdf-table">
          <thead>
            <tr>
              <th>Holding</th>
              <th>Value used</th>
              <th>Recorded source</th>
              <th>Date</th>
              <th className="right">Review</th>
            </tr>
          </thead>
          <tbody>
            {holdings.map((h) => {
              const v = provenance.get(h.id)!;
              return (
                <tr key={h.id}>
                  <td>{h.assetName}</td>
                  <td>{v.label}</td>
                  <td>{[v.detail, v.holdingSource && `holding shows ${v.holdingSource}`].filter(Boolean).join("; ") || "—"}</td>
                  <td>
                    {v.date ? formatCalendarDate(v.date) : "Not recorded"}
                    {v.approvedAt ? `; approved ${formatTimestampDate(v.approvedAt, { timeZone: props.timeZone })}` : ""}
                  </td>
                  <td className="right">{v.review}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </PageWrap>
    );
  }

  // ---------- VALUATION SOURCES & DATES (key market_data_sources) ----------
  if (enabled("market_data_sources")) {
    pages.push(
      <PageWrap key="md" title={titleOf("market_data_sources")} eyebrow={laterEyebrow(12)}>
        <p className="pdf-text">
          Each value is the one used in this proposal: an advisor-approved value where one was locked, otherwise an advisor override, otherwise the holding&apos;s statement, advisor-entered or manual value. Stratovell does not reprice securities from market data. A value carried over from an earlier market-data record is shown with the provider and date recorded at the time. Privately held, illiquid, or alternative investments are valued using advisor-entered or sponsor-reported figures.
        </p>
        {valueDates && <p className="pdf-text">{valueDates}</p>}
        <table className="pdf-table" style={{ marginTop: 12 }}>
          <thead>
            <tr>
              <th>Holding</th>
              <th>Identifier</th>
              <th>Value basis</th>
              <th>Date</th>
              <th>Currency</th>
              <th className="right">Reporting value</th>
            </tr>
          </thead>
          <tbody>
            {holdings.map((h) => (
              <tr key={h.id}>
                <td>{h.assetName}</td>
                <td>{h.identifier?.value ?? "—"}</td>
                <td>{provenance.get(h.id)!.label}</td>
                <td>{provenance.get(h.id)!.date ? formatCalendarDate(provenance.get(h.id)!.date!) : "Not recorded"}</td>
                <td>{h.currency}</td>
                <td className="right">{reportingValue(h) == null ? `Not valued in ${reportingCurrency}` : formatCurrency(reportingValue(h), reportingCurrency, { compact: true })}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </PageWrap>
    );
  }

  // ---------- ASSUMPTIONS ----------
  if (enabled("assumptions")) {
    pages.push(
      <PageWrap key="assumptions" title="Assumptions" eyebrow={laterEyebrow(13)}>
        <ul style={{ paddingLeft: 18, fontSize: "10pt", lineHeight: 1.7 }}>
          <li>
            Reporting currency: <strong>{reportingCurrency}</strong>.{" "}
            {fxSources
              ? `Exchange rates used: ${fxSources}, each listed with its date below.`
              : noConversion
              ? "No currency conversion was needed."
              : "No usable exchange rate is stored for the conversion needed; the holdings affected are not valued."}
          </li>
          <li>Holding values are the statement, advisor-entered, override or approved values listed with their recorded dates under {titleOf("market_data_sources")}; they are not live market prices.</li>
          <li>Manually valued or sponsor-reported values are advisor estimates and may not represent realizable values.</li>
          <li>Income and expense ratio figures use only the advisor-entered yields and expense ratios supplied, with their coverage stated; missing values are not treated as zero.</li>
          <li>The proposal does not model trading costs, custodian fees, market impact, taxes, or after-tax outcomes unless explicitly stated.</li>
        </ul>
        <FxRatesUsed status={fxStatus} reportingCurrency={reportingCurrency} rates={fxRates} holdings={props.holdings} recommendations={recommendations} />
      </PageWrap>
    );
  }

  // ---------- DISCLOSURES ----------
  if (!isRecord && (enabled("disclosures"))) {
    pages.push(
      <PageWrap key="disclosures" title="Disclosures" eyebrow={laterEyebrow(14)}>
        {/* A version's disclosures are frozen with their text; the live preview shows the library's current text. */}
        {(snap ? disclosures : disclosures.map(currentDisclosure)).map((d) => (
          <div className="pdf-disclosure" key={d.id}>
            <h4>{d.title}</h4>
            <div>{resolveFirmPlaceholder(d.body, advisor)}</div>
          </div>
        ))}
      </PageWrap>
    );
  }

  // ---------- APPENDIX HOLDINGS ----------
  if (!isRecord && enabled("appendix_holdings") && props.holdingCurrencyLabels) {
    // #137: each amount with its own currency. Codes throughout, since one column can mix currencies.
    pages.push(
      <PageWrap key="apx_h" title="Appendix — Holdings" eyebrow="A1">
        <table className="pdf-table">
          <thead>
            <tr>
              <th>Holding</th>
              <th>Account</th>
              <th>Asset class</th>
              <th className="right">Value in original currency</th>
              <th className="right">Approved value</th>
              <th className="right">Reporting value ({reportingCurrency})</th>
            </tr>
          </thead>
          <tbody>
            {holdings.map((h) => {
              const l = holdingAmountLabels(h, reportingCurrency, { compact: true, codes: true });
              return (
                <tr key={h.id}>
                  <td>
                    <div>{h.assetName}</div>
                    <div className="pdf-source-tag">{h.identifier?.value ?? "—"}</div>
                  </td>
                  <td>{accounts.find((a) => a.id === h.accountId)?.name ?? "—"}</td>
                  <td>{ASSET_CLASS_LABELS[h.assetClass] ?? "—"}</td>
                  <td className="right">{l.original}</td>
                  <td className="right">{l.approved ?? "—"}</td>
                  <td className="right">
                    {l.reporting ?? `Not valued in ${reportingCurrency}`}
                    {l.convertedFrom && <div className="pdf-source-tag">converted from {l.convertedFrom}</div>}
                    {l.missingRate && <div className="pdf-source-tag">no {l.missingRate} rate</div>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <p className="pdf-source-tag" style={{ marginTop: 6 }}>
          Value in original currency: the holding&apos;s value in its own currency, as on its statement, as entered or as corrected by
          the advisor. Approved value: the value approved for this proposal, in its own currency; where there is one, it is the
          value used. Reporting value: the value used, in {reportingCurrency}.
        </p>
      </PageWrap>
    );
  } else if (!isRecord && (enabled("appendix_holdings"))) {
    // A version approved before #137 reprints its appendix as approved.
    pages.push(
      <PageWrap key="apx_h" title="Appendix — Holdings" eyebrow="A1">
        <table className="pdf-table">
          <thead>
            <tr>
              <th>Holding</th>
              <th>Account</th>
              <th>Asset class</th>
              <th>Currency</th>
              <th className="right">Native value</th>
              <th className="right">{reportingCurrency}</th>
            </tr>
          </thead>
          <tbody>
            {holdings.map((h) => (
              <tr key={h.id}>
                <td>
                  <div>{h.assetName}</div>
                  <div className="pdf-source-tag">{h.identifier?.value ?? "—"}</div>
                </td>
                <td>{accounts.find((a) => a.id === h.accountId)?.name ?? "—"}</td>
                <td>{ASSET_CLASS_LABELS[h.assetClass] ?? "—"}</td>
                <td>{h.currency}</td>
                <td className="right">{formatCurrency(h.nativeMarketValue, h.currency, { compact: true })}</td>
                <td className="right">{reportingValue(h) == null ? `Not valued in ${reportingCurrency}` : formatCurrency(reportingValue(h), reportingCurrency, { compact: true })}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </PageWrap>
    );
  }

  // ---------- APPENDIX ACCOUNTS ----------
  if (!isRecord && (enabled("appendix_accounts"))) {
    pages.push(
      <PageWrap key="apx_a" title="Appendix — Accounts" eyebrow="A2">
        <table className="pdf-table">
          <thead>
            <tr>
              <th>Account</th>
              <th>Type</th>
              <th>Institution</th>
              <th>Country</th>
              <th>Currency</th>
              <th className="right">Holdings</th>
              <th className="right">Reporting value</th>
            </tr>
          </thead>
          <tbody>
            {accounts.map((a) => {
              const items = holdings.filter((h) => h.accountId === a.id);
              const total = valuationTotal(items);
              return (
                <tr key={a.id}>
                  <td>{a.name}</td>
                  <td>{props.accountWording ? accountTypeAndTax(a) : ACCOUNT_TYPE_LABELS[a.type]}</td>
                  <td>{a.institution ?? "—"}</td>
                  <td>{a.country ?? "—"}</td>
                  <td>{a.baseCurrency}</td>
                  <td className="right">{items.length}</td>
                  <td className="right">
                    {formatTotal(total, reportingCurrency, { compact: true })}
                    {total.status === "partial" && ` (${total.unvaluedCount} not valued)`}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </PageWrap>
    );
  }

  // ---------- APPENDIX: VALUATION & EXCHANGE-RATE SOURCES (key appendix_market_data) ----------
  if (enabled("appendix_market_data")) {
    pages.push(
      <PageWrap key="apx_m" title={titleOf("appendix_market_data")} eyebrow="A3">
        <p className="pdf-text">
          The sources of the values and exchange rates this proposal uses. Stratovell does not use a security-price feed: values come from statements, advisor entry or advisor-approved values, and exchange rates are reference rates.
        </p>
        <table className="pdf-table" style={{ marginTop: 8 }}>
          <thead>
            <tr>
              <th>Source</th>
              <th className="right">Count</th>
              <th>Recorded dates</th>
            </tr>
          </thead>
          <tbody>
            {basisBreakdown(holdings).map((r) => (
              <tr key={r.basis}>
                <td>{r.label}</td>
                <td className="right">{r.count}</td>
                <td>{describeDateRange(r.summary) || "Not recorded"}</td>
              </tr>
            ))}
            <tr>
              <td>Exchange rates</td>
              <td className="right">{fxStatus.inUse.length}</td>
              <td>
                {fxSources
                  ? `${fxSources}; each rate and its date are listed under Assumptions`
                  : noConversion
                  ? "No currency conversion was needed"
                  : "No usable exchange rate is stored for the conversion needed"}
              </td>
            </tr>
          </tbody>
        </table>
      </PageWrap>
    );
  }

  // ---------- APPENDIX COMPLIANCE ----------
  // Proposal delivery: a version's checklist is in the advisor record, not the client PDF.
  if (isRecord ? enabled("appendix_compliance") : !(snap && storyLayout) && enabled("appendix_compliance")) {
    pages.push(
      <PageWrap key="apx_c" title="Appendix — Compliance Checklist" eyebrow="A4">
        <ul style={{ paddingLeft: 18, fontSize: "10pt", lineHeight: 1.7 }}>
          <li>Advisor profile complete and on record.</li>
          <li>Client profile complete with risk tolerance, tax sensitivity, and time horizon.</li>
          <li>All holdings advisor-reviewed; manual valuations reviewed for staleness.</li>
          <li>Each value labeled with its source and recorded date.</li>
          <li>Required disclosures included.</li>
          <li>Recommendations reviewed and approved.</li>
        </ul>
      </PageWrap>
    );
  }

  // Controller ruling 2: a concise client document lets the named short sections share the box before them instead of
  // starting a page of their own. Order, headings and numbers are unchanged; a version without the marker and the
  // advisor record keep one section per box.
  const joinLayout = !isRecord && !!props.clientSections;
  const laidOut = joinLayout ? joinSections(pages) : pages;
  return (
    <div className="pdf-document">
      {/* Accent is a validated #RRGGBB, so interpolating it into CSS is safe. */}
      {accent && <style>{`:root{--gold-500:${accent};--gold-300:${accentTint(accent)}}`}</style>}
      {joinLayout && <style>{conciseClientPrintCss(`${advisor.firmName} · Prepared ${today}${snap ? ` · Approved version ${snap.version}` : ""}`)}</style>}
      {laidOut}
    </div>
  );

  function joinSections(list: React.ReactNode[]): React.ReactNode[] {
    const out: React.ReactNode[] = [];
    let previous: string | null = null;
    for (const node of list) {
      const el = React.isValidElement(node) && node.type === PageWrap ? (node as React.ReactElement<React.ComponentProps<typeof PageWrap>>) : null;
      const key = el ? String(el.key) : null;
      const host = out[out.length - 1];
      if (el && key && previous && joinsPrevious(key, previous) && React.isValidElement(host) && host.type === PageWrap) {
        const h = host as React.ReactElement<React.ComponentProps<typeof PageWrap>>;
        out[out.length - 1] = React.cloneElement(h, { joined: [...(h.props.joined ?? []), { key, title: el.props.title, eyebrow: el.props.eyebrow, children: el.props.children }] });
      } else out.push(node);
      previous = key;
    }
    return out;
  }
}

// Wraps rendered body markup into a complete print-ready HTML document.
// Used by the server-side PDF generation route which feeds the result
// straight into Puppeteer's setContent().
export function buildPrintableHtml(props: ProposalPdfTemplateProps, body: string): string {
  const safe = (s: string) => s.replace(/[<>"]/g, "");
  return `<!doctype html>
<html lang="${safe(props.client.locale ?? "en")}">
<head>
<meta charset="utf-8"/>
<title>${safe(props.client.householdName ?? props.client.fullName)} — Wealth Proposal</title>
<meta name="author" content="${safe(props.advisor.name)}"/>
<style>${PDF_BASE_CSS}</style>
</head>
<body>${body}</body>
</html>`;
}

function Stat({ label, value, hint }: { label: string; value: React.ReactNode; hint?: string }) {
  return (
    <div className="pdf-card">
      <div className="pdf-stat-label">{label}</div>
      <div className="pdf-stat-value">{value}</div>
      {hint && <div className="pdf-stat-hint">{hint}</div>}
    </div>
  );
}

function KvBlock({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="pdf-eyebrow" style={{ fontSize: "7pt" }}>{label}</div>
      <div style={{ fontSize: "9pt", color: "var(--ink-700)", lineHeight: 1.5 }}>{value}</div>
    </div>
  );
}

function AllocationList({ rows, currency }: { rows: { label: string; value: number; pct: number }[]; currency: string }) {
  const max = Math.max(...rows.map((r) => r.pct), 1);
  return (
    <div>
      {rows.map((r) => (
        <div className="pdf-allocation-row" key={r.label}>
          <div className="label">{r.label}</div>
          <div className="bar"><div className="bar-fill" style={{ width: `${(r.pct / max) * 100}%` }} /></div>
          <div className="pct">{formatPercent(r.pct, 1)}</div>
          <div className="val">{formatCurrency(r.value, currency, { compact: true })}</div>
        </div>
      ))}
    </div>
  );
}

// The exchange rates the proposal's figures actually use: each stored rate
// (in the orientation it's stored), its own date, source and age, any cross
// rates through USD, and the advisor's confirmation of rates older than the
// policy (#26). Rates that are stored but unused aren't listed.
/** An exchange rate as the PDF prints it: four decimals, or four significant figures for a small rate. */
const fxRateText = (r: number) => (r >= 0.1 ? r.toFixed(4) : r.toPrecision(4));

function FxRatesUsed({
  status,
  reportingCurrency,
  rates,
  holdings,
  recommendations,
}: {
  status: FxFreshness;
  reportingCurrency: string;
  rates: FxRate[];
  holdings: Holding[];
  recommendations: Recommendation[];
}) {
  const rateText = fxRateText;
  const crosses = [
    ...new Set([...holdings.map((h) => h.proposalApprovedValue?.currency ?? h.currency), ...recommendations.filter((r) => r.approvedByAdvisor).map((r) => r.currency)]),
  ]
    .filter((c) => c !== reportingCurrency)
    .map((c) => ({ from: c, r: resolveFxRate(rates, c, reportingCurrency) }))
    .filter((x) => x.r?.path === "cross");
  const c = status.confirmation;
  return (
    <div style={{ marginTop: 14 }}>
      <div className="pdf-stat-label">Exchange rates used in this proposal</div>
      {status.inUse.length === 0 ? (
        <p className="pdf-text" style={{ marginTop: 6 }}>No currency conversion was needed: every value is already in {reportingCurrency}.</p>
      ) : (
        <table className="pdf-table" style={{ marginTop: 6 }}>
          <thead>
            <tr>
              <th>Rate</th>
              <th style={{ textAlign: "right" }}>Value</th>
              <th>As of</th>
              <th>Source</th>
              <th>Age</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {status.inUse.map((l) => (
              <tr key={l.key}>
                <td>{l.base}/{l.quote}</td>
                <td style={{ textAlign: "right" }}>{rateText(l.rate)}</td>
                <td>{utcDate(l.asOf)}</td>
                <td>{l.source}</td>
                <td>{l.ageDays} day{l.ageDays === 1 ? "" : "s"}</td>
                <td>
                  {l.unverified ? "unverified (fallback data)" : l.stale ? "stale" : "current"}
                  {l.notInLastRefresh ? "; not in last refresh" : ""}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {crosses.map(({ from, r }) => (
        <p key={from} className="pdf-text" style={{ marginTop: 4 }}>
          The {from} to {reportingCurrency} rate is a cross rate through USD ({r!.legs.map((leg) => `${leg.base}/${leg.quote}`).join(" and ")}).
        </p>
      ))}
      <p className="pdf-text" style={{ marginTop: 4 }}>
        Reference rates, not transaction rates. A rate is treated as current for {STALE_FX_DAYS} days after its date, an initial product policy rather than
        an industry or regulatory standard.
      </p>
      {status.attention.length > 0 &&
        (c.state === "valid" ? (
          <p className="pdf-text" style={{ marginTop: 4 }}>
            Rates older than {STALE_FX_DAYS} days ({c.record!.pairs.join(", ")}, oldest {c.record!.oldestRateDate}) were confirmed by the advisor on{" "}
            {utcMinute(c.record!.confirmedAt)}; the confirmation expires {utcMinute(c.expiresAt!)}.
          </p>
        ) : (
          <p className="pdf-text" style={{ marginTop: 4 }}>
            Not confirmed: {status.attention.map((l) => `${l.base}/${l.quote}`).join(", ")} {status.attention.length === 1 ? "is" : "are"} older than {STALE_FX_DAYS} days
            or unverified, and the advisor hasn&apos;t confirmed {status.attention.length === 1 ? "it" : "them"}
            {c.state === "expired" ? " (an earlier confirmation expired)" : c.state === "changed" ? " (an earlier confirmation no longer applies: the rates or their use changed)" : c.state === "invalid" ? " (the stored confirmation isn't valid)" : ""}.
          </p>
        ))}
    </div>
  );
}
