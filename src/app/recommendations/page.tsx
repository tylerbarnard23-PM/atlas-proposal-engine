"use client";

import * as React from "react";
import { holdingsFromIncompleteImports } from "@/engines/importCompleteness";
import { linkTargets, linkToHolding, unresolvedRecommendationLinks } from "@/engines/recommendationLinks";
import { ImportNotice, IncompleteImportTag } from "@/components/import/ImportNotice";
import Link from "next/link";
import { Ban, Bot, CheckCheck, CheckCircle2, Plus, RotateCcw, Trash2 } from "lucide-react";
import { useAtlasStore } from "@/store/useStore";
import { ClientOnly } from "@/components/layout/ClientOnly";
import { PageHeader } from "@/components/ui/Section";
import { Embedded } from "@/components/ui/stageContext";
import { Card, CardBody } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Input, Label, Select, Textarea } from "@/components/ui/Input";
import { EmptyState } from "@/components/ui/EmptyState";
import { Drawer } from "@/components/ui/Drawer";
import { ReasonPicker } from "@/components/ui/ReasonPicker";
import type { Holding, Recommendation, RecommendationStatus, RecommendationType } from "@/domain/types";
import { proposedCashShortfalls } from "@/engines/proposalEngine";
import { useNormalizedHoldings } from "@/hooks/useNormalizedHoldings";
import { useFxNow } from "@/hooks/useFxNow";
import { hasMoneyAmounts, newRecommendation } from "@/engines/recommendationAmounts";
import { hasReason, isKeepCurrent, keepCurrentDraft } from "@/engines/keepCurrent";
import { compareKeepAndMove } from "@/engines/keepOrMove";
import { KeepOrMovePanel } from "@/components/recommendations/KeepOrMovePanel";
import { draftMembership, joinsOpenDraft, restatementMessage } from "@/engines/allocationDesk";
import { strategiesNeedingReview } from "@/engines/allocationBasis";
import { ASSET_CLASS_LABELS } from "@/domain/assetTaxonomy";
import { cn } from "@/utils/cn";
import { describeFunding, summarizePreview } from "@/components/recommendations/recEffect";
import { RecPreview } from "@/components/recommendations/RecPreview";
import { previewRecommendation } from "@/engines/recommendationPreview";
import { actionTaxFacts } from "@/engines/actionTaxFacts";
import { TaxFactsNote } from "@/components/recommendations/TaxFactsNote";
import { exampleKind, originLabel, originOf } from "@/engines/recommendationOrigin";
import { actionShareReferences, referenceWarning } from "@/copilot/shareReferences";
import { bulkApproval } from "@/engines/bulkApproval";
import { approvalRestriction, candidateGaps, isExploratory } from "@/engines/allocationProposal";
import { CandidateReview } from "@/components/recommendations/CandidateReview";
import { focusAnchor } from "@/components/engagement/StageNav";
import { ActiveExamplesNotice } from "@/components/recommendations/ExampleSections";
import { EmptyRecommendations, SampleRecommendationsNotice } from "@/components/recommendations/EmptyRecommendations";
import { CurrencyReviewPanel } from "@/components/recommendations/CurrencyReviewPanel";
import { RecCurrencyField } from "@/components/recommendations/RecCurrencyField";
import { formatCurrency, formatTimestampDate, todayIso, weightsText } from "@/utils/formatting";

const TYPES: RecommendationType[] = [
  "buy", "sell", "hold", "reduce", "increase", "rebalance", "transfer",
  "consolidate_accounts", "tax_loss_harvest", "improve_asset_location",
  "currency_hedge", "replace_high_fee_fund", "increase_diversification",
  "reduce_concentration", "raise_cash", "add_income_strategy",
  "add_downside_protection", "add_insurance_coverage", "adjust_risk_level",
  "refinance_liability", "pay_down_debt", "review_private_valuation",
  "review_source_data", "refresh_market_data", "request_updated_statement",
  "custom",
];

const REJECT_REASONS = ["Client declined", "Not suitable", "Tax impact too high", "Timing"];

/** The holding picker's entry for a removed account link (never saved as a holding). */
const REMOVED_ACCOUNT = "__removed_account__";
const STATUSES: RecommendationStatus[] = ["draft", "needs_review", "approved", "excluded", "implemented"];

export default function RecommendationsPage() {
  return (
    <ClientOnly>
      <Inner />
    </ClientOnly>
  );
}

function Inner() {
  const embedded = React.useContext(Embedded);
  const recs = useAtlasStore((s) => s.recommendations);
  const accounts = useAtlasStore((s) => s.accounts);
  const upsert = useAtlasStore((s) => s.upsertRecommendation);
  const fxRates = useAtlasStore((s) => s.fxRates);
  const { holdings: normalized, reportingCurrency } = useNormalizedHoldings();
  const now = useFxNow();
  const fx = React.useMemo(() => ({ reportingCurrency, rates: fxRates, now }), [reportingCurrency, fxRates, now]);
  const shortfalls = React.useMemo(
    () => proposedCashShortfalls(normalized, recs.filter((r) => r.approvedByAdvisor), accounts, fx),
    [normalized, recs, accounts, fx]
  );
  const remove = useAtlasStore((s) => s.removeRecommendation);
  // #119 (review finding 4): approved strategies whose material facts changed since the decision or the last re-review.
  const client = useAtlasStore((s) => s.client);
  const rawHoldings = useAtlasStore((s) => s.holdings);
  const classifications = useAtlasStore((s) => s.classifications);
  // Codex review of 7a98738 (P1): a purchase the client's restrictions now refuse, judged as the store judges approval.
  const restrictionOf = (r: Recommendation) => approvalRestriction(r, { recommendations: recs, client, holdings: rawHoldings, classifications });
  const activeDraft = useAtlasStore((s) => s.workingDraft);
  const otherDrafts = useAtlasStore((s) => s.alternatives);
  const staleStrategies = React.useMemo(
    () =>
      new Map(
        strategiesNeedingReview({ client, accounts, holdings: rawHoldings, fxRates, reportingCurrency: client.proposalOutputCurrency, recommendations: recs, drafts: [activeDraft, ...otherDrafts] }).map((x) => [x.id, x.changes])
      ),
    [client, accounts, rawHoldings, fxRates, recs, activeDraft, otherDrafts]
  );
  const approveAll = useAtlasStore((s) => s.approveAllRecommendations);
  const isRejected = (r: Recommendation) => r.status === "excluded";
  const rejectRec = useAtlasStore((s) => s.rejectRecommendation);
  const reopenRec = useAtlasStore((s) => s.reopenRecommendation);
  const [rejecting, setRejecting] = React.useState<string | null>(null);
  // Rejected ones sink to the bottom; otherwise keep the advisor's order.
  const ordered = React.useMemo(() => [...recs.filter((r) => !isRejected(r)), ...recs.filter(isRejected)], [recs]);
  const [approvedNotice, setApprovedNotice] = React.useState<number | null>(null);

  // #113: bulk approval covers exactly the eligible records in the open view (bulkApproval: pending, a known Claude or
  // advisor origin, sized explicitly). The same list gives the count, the confirmation and the ids submitted.
  // Records whose origin wasn't recorded and examples (prewritten, scripted or test) are never approved in bulk.
  function onApproveAll() {
    const pending = bulk.eligible;
    if (pending.length === 0) return;
    const fromConnector = pending.filter((r) => originOf(r).kind === "connector").length;
    const fromClaude = pending.filter((r) => originOf(r).kind === "claude").length;
    const fromAdvisor = pending.length - fromClaude - fromConnector;
    const left = [
      bulk.unknownPending.length ? `${bulk.unknownPending.length} with origin not recorded` : "",
      bulk.needsSize.length ? `${bulk.needsSize.length} that need${bulk.needsSize.length === 1 ? "s" : ""} an explicit size first` : "",
      bulk.exploratory.length ? `${bulk.exploratory.length} exploratory (never approved)` : "",
    ].filter(Boolean);
    const ok = confirm(
      `Approve the ${pending.length} eligible pending recommendation${pending.length === 1 ? "" : "s"}${view === "draft" ? ` in "${draft.name}"` : ""} and include ${pending.length === 1 ? "it" : "them"} in the PDF?` +
        (fromClaude === pending.length
          ? `\n\n${fromClaude === 1 ? "It is a Claude draft" : "They are Claude drafts"}.`
          : fromClaude
            ? `\n\n${fromClaude} of these ${fromClaude === 1 ? "is a Claude draft" : "are Claude drafts"}${fromAdvisor ? "; the rest are advisor-authored" : ""}.`
            : fromAdvisor === pending.length
              ? `\n\n${pending.length === 1 ? "It is" : "They are"} advisor-authored.`
              : "") +
        (fromConnector ? `\n\n${fromConnector} of ${fromConnector === 1 ? "them was" : "them were"} returned via connector (Use in Claude): the model that wrote ${fromConnector === 1 ? "it" : "them"} is unverified.` : "") +
        (left.length ? `\n\nNot included: ${left.join(" and ")}. Review those on their own cards.` : "") +
        "\n\nExamples (prewritten, scripted or test) are never approved in bulk: approve one on its own card if you mean to use it." +
        "\n\nApproved recommendations reshape the Before / After allocation and appear in the client proposal. You can unapprove any of them afterwards."
    );
    if (ok) setApprovedNotice(approveAll(pending.map((r) => r.id)));
  }
  const [editing, setEditing] = React.useState<Recommendation | null>(null);
  // Delete straight from the list, with Undo instead of a confirm dialog.
  const [deleted, setDeleted] = React.useState<{ rec: Recommendation; index: number } | null>(null);
  const restore = useAtlasStore((s) => s.restoreRecommendation);
  function deleteRec(r: Recommendation) {
    setDeleted({ rec: r, index: recs.findIndex((x) => x.id === r.id) });
    remove(r.id);
  }
  // Recommendations on holdings from an import that isn't fully accounted for.
  const sourceDocuments = useAtlasStore((s) => s.sourceDocuments);
  const fromIncomplete = React.useMemo(() => holdingsFromIncompleteImports(sourceDocuments, normalized), [sourceDocuments, normalized]);
  // Linked holding or account removed: kept for the advisor's review (engines/recommendationLinks).
  const unresolved = React.useMemo(
    () => new Map(unresolvedRecommendationLinks({ recommendations: recs, holdings: normalized, accounts }).map((l) => [l.recommendationId, l])),
    [recs, normalized, accounts]
  );
  // D5 usability slice: the active alternative's recommendations, or all of them. A view only filters the list.
  const draft = useAtlasStore((s) => s.workingDraft);
  const alternatives = useAtlasStore((s) => s.alternatives);
  const setDraftMember = useAtlasStore((s) => s.setDraftMember);
  const membership = React.useMemo(() => draftMembership(recs, draft, alternatives), [recs, draft, alternatives]);
  const inDraft = React.useMemo(() => new Set(membership.current.map((r) => r.id)), [membership]);
  // From a link such as Copilot's "Review and approve on Recommendations": ?view=draft&focus=id1,id2.
  const [focus] = React.useState<Set<string>>(() => new Set((new URLSearchParams(window.location.search).get("focus") ?? "").split(",").filter(Boolean)));
  const [view, setView] = React.useState<"draft" | "all">(() => {
    const asked = new URLSearchParams(window.location.search).get("view");
    if ([...focus].some((id) => !inDraft.has(id))) return "all";
    if (asked === "draft" || asked === "all") return asked;
    return membership.current.length > 0 ? "draft" : "all";
  });
  // The record just saved from the editor (?saved=id after a save): shown in whichever view is open,
  // even one that would filter it out, until the view changes or it's dismissed. Its membership and
  // approval are left exactly as saved.
  const [saved, setSaved] = React.useState<string | null>(() => new URLSearchParams(window.location.search).get("saved"));
  const savedRec = saved ? recs.find((r) => r.id === saved) ?? null : null;
  const savedOwner = savedRec && !inDraft.has(savedRec.id) ? alternatives.find((a) => a.memberIds.includes(savedRec.id))?.name ?? null : null;
  function rememberSaved(id: string | null) {
    setSaved(id);
    const u = new URL(window.location.href);
    if (id) u.searchParams.set("saved", id);
    else u.searchParams.delete("saved");
    window.history.replaceState(window.history.state, "", u);
  }
  function changeView(v: "draft" | "all") {
    setView(v);
    if (saved) rememberSaved(null);
  }
  React.useEffect(() => {
    if (!saved) return;
    const card = document.getElementById(`rec-${saved}`);
    card?.scrollIntoView({ block: "center" });
    card?.focus();
  }, [saved]);
  const shown = view === "draft" ? ordered.filter((r) => inDraft.has(r.id) || r.id === saved) : ordered;
  // #113: Claude and advisor recommendations (and records whose origin wasn't recorded) fill the list; examples are
  // kept apart: scripted and test examples in their own section, prewritten samples under a collapsed Saved examples.
  const mainShown = shown.filter((r) => exampleKind(r) == null);
  const runExamplesShown = shown.filter((r) => exampleKind(r) === "scripted" || exampleKind(r) === "test");
  const samplesShown = shown.filter((r) => exampleKind(r) === "sample");
  const examplesInView = runExamplesShown.length + samplesShown.length;
  const bulk = bulkApproval(mainShown, { recommendations: recs, client, holdings: rawHoldings, classifications });
  const nonSampleCount = recs.filter((r) => exampleKind(r) !== "sample").length;
  // An approved example still shapes the proposal and the PDF wherever its card is listed.
  const activeExamples = recs.filter((r) => exampleKind(r) != null && r.approvedByAdvisor && !isRejected(r));
  const withdrawExamples = useAtlasStore((s) => s.withdrawExamplesFromProposal);
  const [withdrawnNotice, setWithdrawnNotice] = React.useState<number | null>(null);
  // Opened from the start when the record just saved or focused is a saved example, so it can be shown.
  const [samplesOpen, setSamplesOpen] = React.useState(() => recs.some((r) => (r.id === saved || focus.has(r.id)) && exampleKind(r) === "sample"));
  function showExamples() {
    changeView("all");
    if (activeExamples.some((r) => exampleKind(r) === "sample")) setSamplesOpen(true);
    const first = activeExamples[0];
    if (first) setTimeout(() => document.getElementById(`rec-${first.id}`)?.scrollIntoView({ block: "center" }), 0);
  }
  const outside = recs.length - membership.current.length;
  const approvedOutside = recs.filter((r) => r.approvedByAdvisor && !inDraft.has(r.id)).length;
  const unresolvedOutside = recs.filter((r) => unresolved.has(r.id) && !inDraft.has(r.id)).length;
  React.useEffect(() => {
    const first = recs.find((r) => focus.has(r.id));
    if (first) document.getElementById(`rec-${first.id}`)?.scrollIntoView({ block: "center" });
    // Once, on arrival.
  }, []);
  // Each card's effect, simulated with the complete engine (the same
  // simulation as the editor's live preview), so cards, preview and proposal agree.
  const previews = React.useMemo(
    () =>
      Object.fromEntries(
        recs.map((r) => [r.id, previewRecommendation({ rec: r, holdings: normalized, recommendations: recs, accounts, fx, sourceDocuments })])
      ),
    [recs, normalized, accounts, fx, sourceDocuments]
  );

  function newRec() {
    setEditing(newRecommendation(reportingCurrency));
  }
  // Keep current or Move toward my model, on the working draft's scope, model and funding rules.
  const keepOrMove = React.useMemo(
    () => compareKeepAndMove({ holdings: normalized, accounts, recommendations: recs, draft: activeDraft, fx }),
    [normalized, accounts, recs, activeDraft, fx]
  );
  const approvedNow = React.useMemo(() => {
    const approved = recs.filter((r) => r.approvedByAdvisor);
    const keeps = approved.filter(isKeepCurrent).length;
    const changes = approved.length - keeps;
    if (approved.length === 0) return "Approved now: nothing yet.";
    if (changes === 0) return "Approved now: Keep current.";
    return `Approved now: ${changes} recommendation${changes === 1 ? "" : "s"}${keeps ? " and a Keep current" : ""}.`;
  }, [recs]);
  // Recommendation builder: a reasoned no-change proposal, written by the advisor.
  function keepCurrent() {
    setEditing(keepCurrentDraft(newRecommendation(reportingCurrency)));
  }

  // One recommendation card (the same card in every section).
  function renderCard(r: Recommendation) {
    const rejected = isRejected(r);
    const preview = previews[r.id];
    const effect = summarizePreview(preview);
    const focused = focus.has(r.id);
    const justSaved = r.id === saved;
    return (
      <Card
        key={r.id}
        id={`rec-${r.id}`}
        tabIndex={-1}
        data-testid={justSaved ? "rec-saved" : focused ? "rec-focused" : undefined}
        className={cn("scroll-mt-4 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-navy-500", rejected && "opacity-80 bg-slatey-50", (focused || justSaved) && "ring-2 ring-navy-300")}
      >
        <CardBody>
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                {justSaved ? <Badge tone="navy">Just saved</Badge> : focused && <Badge tone="navy">Just added</Badge>}
                <Badge tone="navy">{r.type.replace(/_/g, " ")}</Badge>
                {rejected ? (
                  <Badge tone="negative">Rejected</Badge>
                ) : (
                  <Badge tone={r.approvedByAdvisor ? "positive" : "warning"}>
                    {r.approvedByAdvisor ? "Approved" : "Not approved"}
                  </Badge>
                )}
                <Badge tone="neutral">{r.priority} priority</Badge>
                <Badge tone={originLabel(r).tone} title={originLabel(r).detail} data-testid="rec-origin">
                  {originLabel(r).label}
                </Badge>
                {r.includeInPdf && <Badge tone="gold">In PDF prose</Badge>}
                {view === "all" && <Badge tone="neutral">{inDraft.has(r.id) ? `In ${draft.name}` : alternatives.find((a) => a.memberIds.includes(r.id))?.name ? `In ${alternatives.find((a) => a.memberIds.includes(r.id))!.name}` : "In no draft"}</Badge>}
                {r.relatedHoldingId && fromIncomplete.has(r.relatedHoldingId) && <IncompleteImportTag />}
                {unresolved.has(r.id) && (
                  <Badge tone="warning" title="Relink it to a current holding or account, reject it or delete it. The final PDF waits for this review.">
                    Linked {linkTargets(unresolved.get(r.id)!)} removed: review
                  </Badge>
                )}
              </div>
              <h4 className={`font-serif text-lg mt-1.5 ${rejected ? "text-ink-500 line-through decoration-ink-300" : "text-ink-900"}`}>{r.title}</h4>
              {!rejected && isKeepCurrent(r) && !hasReason(r) && (
                <p className="mt-1 text-[12px] font-medium text-warning-600" data-testid="keep-current-needs-reason">
                  Add the reason for keeping the current holdings (Edit) before approving it. It is printed in the proposal.
                </p>
              )}
              {!rejected && restatementMessage(r) && (
                <p className="mt-1 text-[13px] text-warning-600">
                  {r.approvedByAdvisor ? "Approved before amounts were required: it keeps its saved effect. " : ""}
                  {restatementMessage(r)}
                </p>
              )}
              {rejected && (
                <p className="mt-1 text-[13px] text-negative-600">
                  Rejected{r.rejectedAt ? ` ${formatTimestampDate(r.rejectedAt)}` : ""}
                  {r.rejectionReason ? `: ${r.rejectionReason}` : ""}. Not applied to the Before / After and left out of the PDF.
                </p>
              )}
              <p className="text-sm text-ink-600 mt-1 leading-relaxed">{r.rationale}</p>
              {/* #123 (live Claude web test): share labels a returned draft left that couldn't be matched, flagged until edited. */}
              {actionShareReferences(r).length > 0 && (
                <p role="note" className="mt-1 rounded bg-warning-50 px-2 py-1 text-[13px] text-ink-800 ring-1 ring-inset ring-warning-500/40" data-testid="rec-unresolved-refs">
                  <span className="font-medium">{referenceWarning(actionShareReferences(r)).lead}</span> {referenceWarning(actionShareReferences(r)).detail}
                </p>
              )}
              {/* #119: an allocation strategy's weights, labelled as a judgment; what approved actions achieve is shown with the version. */}
              {r.allocationStrategy && (
                <p className="mt-1 text-[13px] text-ink-700" data-testid="rec-allocation-strategy">
                  <span className="font-medium">{r.allocationStrategy.outcome === "maintain" ? "Keeps the current mix" : "Proposed mix"} (a judgment, not a calculated result):</span>{" "}
                  {weightsText(r.allocationStrategy.proposedWeights, (c) => ASSET_CLASS_LABELS[c] ?? c)}
                  <span className="text-ink-500">
                    {" "}
                    (when proposed: {weightsText(r.allocationStrategy.currentWeights, (c) => ASSET_CLASS_LABELS[c] ?? c)}). Its implementation is the separate actions you approve; the version shows what they achieve.
                  </span>
                </p>
              )}
              {/* PR 6b: an exploratory decision is shown for review and never approved. */}
              {isExploratory(r, recs, client) && <ExploratoryNote r={r} />}
              {restrictionOf(r) && (
                <p role="note" className="mt-2 rounded-md bg-warning-50 px-3 py-2 text-[13px] text-ink-800 ring-1 ring-inset ring-warning-500/40" data-testid="rec-restricted">
                  <span className="font-medium">Restricted, not approvable.</span> {restrictionOf(r)} Remove that purchase from the proposal, or correct what&apos;s recorded.
                </p>
              )}
              {r.allocationStrategy && staleStrategies.has(r.id) && <StrategyReReview id={r.id} changes={staleStrategies.get(r.id)!} anchor={r.id === staleStrategies.keys().next().value} />}
              {r.allocationStrategy?.reviews?.length ? (
                <p className="mt-1 text-[12px] text-ink-500" data-testid="rec-allocation-reviews">
                  Re-reviewed {r.allocationStrategy.reviews.length === 1 ? "once" : `${r.allocationStrategy.reviews.length} times`}; last {formatTimestampDate(r.allocationStrategy.reviews[r.allocationStrategy.reviews.length - 1].at)}: {r.allocationStrategy.reviews[r.allocationStrategy.reviews.length - 1].note}
                </p>
              ) : null}
              {!rejected && (
              <div
                data-testid="rec-card-effect"
                className={`mt-2 text-[12px] tabular px-2.5 py-1.5 rounded-md inline-block space-y-0.5 ${
                  effect.tone === "positive"
                    ? "bg-positive-50 text-positive-600"
                    : effect.tone === "negative"
                    ? "bg-negative-50 text-negative-600"
                    : effect.tone === "warning"
                    ? "bg-warning-50 text-warning-600"
                    : "bg-slatey-100 text-ink-700"
                }`}
              >
                <div>
                  {r.approvedByAdvisor ? "↻ " : "○ "}
                  {effect.position ? `This recommendation alone: ${effect.position}` : effect.headline}
                </div>
                {effect.position && preview.funding && (
                  <div data-testid="rec-card-funding" data-status={preview.funding.status} className={preview.funding.status === "underfunded" ? "font-medium text-warning-600" : undefined}>
                    {describeFunding(preview.funding, reportingCurrency)}
                  </div>
                )}
                {effect.position && effect.cash && <div>{effect.cash}</div>}
                <TaxFactsNote facts={actionTaxFacts(r, { holdings: normalized, accounts, preview })} testId="rec-card-tax-facts" />
                {effect.combined && <div className="text-ink-700">{effect.combined}</div>}
              </div>
              )}
              {!rejected && preview.amounts && (
                <p className="mt-1 text-2xs text-ink-500 tabular">
                  Amount: {preview.amounts}. Any figures written in the text above are as entered, not converted.
                </p>
              )}
              {!rejected && (
                <CurrencyReviewPanel rec={r} fx={fx} onResolve={(next) => upsert({ ...next, updatedAt: todayIso() })} onEdit={() => setEditing(r)} />
              )}
            </div>
            <div className="flex flex-col gap-2 shrink-0">
              {rejected ? (
                <Button size="sm" variant="secondary" iconLeft={<RotateCcw className="h-3.5 w-3.5" />} onClick={() => reopenRec(r.id)}>
                  Reopen
                </Button>
              ) : (
                <>
                  <Button size="sm" variant="secondary" onClick={() => setEditing(r)}>Edit</Button>
                  <Button
                    size="sm"
                    variant={r.approvedByAdvisor ? "secondary" : "primary"}
                    disabled={!r.approvedByAdvisor && (isExploratory(r, recs, client) || !!restrictionOf(r) || !!restatementMessage(r) || (isKeepCurrent(r) && !hasReason(r)))}
                    title={
                      !r.approvedByAdvisor && isExploratory(r, recs, client)
                        ? "Exploratory: it can't be approved as part of a complete proposal"
                        : !r.approvedByAdvisor && restrictionOf(r)
                        ? "Restricted: the client's restrictions don't allow this purchase"
                        : !r.approvedByAdvisor && restatementMessage(r)
                        ? "Enter an explicit amount first"
                        : !r.approvedByAdvisor && isKeepCurrent(r) && !hasReason(r)
                        ? "Add the reason for keeping the current holdings first"
                        : undefined
                    }
                    onClick={() => {
                      // A linked replacement is approved (or unapproved) as a whole (D2).
                      const legs = r.linked ? recs.filter((x) => x.linked?.groupId === r.linked!.groupId) : [r];
                      for (const leg of legs)
                        upsert({
                          ...leg,
                          approvedByAdvisor: !r.approvedByAdvisor,
                          status: !r.approvedByAdvisor ? "approved" : leg.status,
                          includeInPdf: !r.approvedByAdvisor ? true : leg.includeInPdf,
                        });
                    }}
                  >
                    {r.approvedByAdvisor ? "Unapprove" : "Approve"}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="text-negative-600 hover:bg-negative-50"
                    aria-label={`Reject ${r.title}`}
                    iconLeft={<Ban className="h-3.5 w-3.5" />}
                    onClick={() => setRejecting(rejecting === r.id ? null : r.id)}
                  >
                    Reject
                  </Button>
                </>
              )}
              <Button
                size="sm"
                variant="ghost"
                aria-label={`Delete ${r.title}`}
                iconLeft={<Trash2 className="h-3.5 w-3.5" />}
                onClick={() => deleteRec(r)}
              >
                Delete
              </Button>
            </div>
          </div>
          {/* PR 6c-2: the advisor's review of a new candidate, the only thing that makes it executable. Full card width. */}
          {!rejected && r.destination?.candidate && <CandidateReview rec={r} />}
          {rejecting === r.id && !rejected && (
            <ReasonPicker
              className="mt-3"
              tone="negative"
              prompt="Why reject this recommendation? (optional, kept for the record)"
              reasons={REJECT_REASONS}
              confirmLabel="Reject recommendation"
              onConfirm={(reason) => {
                rejectRec(r.id, reason);
                setRejecting(null);
              }}
              onCancel={() => setRejecting(null)}
            />
          )}
        </CardBody>
      </Card>
    );
  }

  return (
    <>
      <PageHeader
        eyebrow="Advisor Recommendations"
        title="Recommendation Builder"
        description="Approving a recommendation reshapes the Before / After allocation immediately. The Include-in-PDF toggle controls only whether its prose appears in the final document. Holding values are confirmed separately, in Accounts & Assets."
        actions={
          <>
            {/* Task 7: on the Proposal screen, Claude is the Prepare step above. */}
            {!embedded && (
              <Link href="/engagement/proposal">
                <Button variant="secondary" iconLeft={<Bot className="h-4 w-4" />}>
                  Analyze with Stratovell AI
                </Button>
              </Link>
            )}
            <Button
              variant="secondary"
              onClick={onApproveAll}
              disabled={bulk.eligible.length === 0}
              iconLeft={<CheckCheck className="h-4 w-4" />}
              data-testid="approve-all"
            >
              {bulk.eligible.length > 0
                ? `Approve all eligible (${bulk.eligible.length})`
                : bulk.anyEligibleApproved
                ? "All eligible approved"
                : "Nothing eligible to approve"}
            </Button>
            <Button variant="secondary" onClick={keepCurrent} data-testid="keep-current">
              Keep current holdings
            </Button>
            <Button onClick={newRec} iconLeft={<Plus className="h-4 w-4" />}>
              New recommendation
            </Button>
          </>
        }
      />

      {bulk.unknownPending.length > 0 && (
        <p className="mb-4 text-2xs text-ink-500" data-testid="bulk-approval-unknown-note">
          {bulk.unknownPending.length === 1
            ? "1 listed with origin not recorded isn’t approved in bulk: review it on its card."
            : `${bulk.unknownPending.length} listed with origin not recorded aren’t approved in bulk: review each on its card.`}
        </p>
      )}

      {approvedNotice != null && approvedNotice > 0 && (
        <div role="status" className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md bg-positive-50 ring-1 ring-inset ring-positive-500/40 px-4 py-2.5 text-[13px]">
          <span className="inline-flex items-center gap-1.5 font-semibold text-positive-600">
            <CheckCircle2 className="h-4 w-4" />
            Approved {approvedNotice} recommendation{approvedNotice === 1 ? "" : "s"} and included {approvedNotice === 1 ? "it" : "them"} in the PDF.
          </span>
          <Link href="/engagement/deliver/documents" className="font-medium text-navy-700 hover:underline">Check readiness in PDF Preview →</Link>
        </div>
      )}

      {savedRec && (
        <div role="status" className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md bg-navy-50 ring-1 ring-inset ring-navy-200 px-4 py-2.5 text-[13px] text-ink-800" data-testid="rec-saved-notice">
          <CheckCircle2 className="h-4 w-4 text-navy-700" />
          <span>
            {inDraft.has(savedRec.id) ? (
              <>Saved &ldquo;{savedRec.title || "Untitled recommendation"}&rdquo; in &ldquo;{draft.name}&rdquo;.</>
            ) : (
              <>
                Saved &ldquo;{savedRec.title || "Untitled recommendation"}&rdquo;. It isn&apos;t in &ldquo;{draft.name}&rdquo; ({savedOwner ? <>it&apos;s in &ldquo;{savedOwner}&rdquo;</> : "it's in no draft"})
                {view === "draft" ? ", so it's shown here until you change the view." : "."} To include it, tick In draft on the allocation desk.
              </>
            )}{" "}
            {savedRec.approvedByAdvisor ? "Approved." : "Not approved."}
          </span>
          <button className="ml-auto text-ink-500 hover:text-ink-800" onClick={() => rememberSaved(null)}>Dismiss</button>
        </div>
      )}

      {deleted && (
        <div role="status" className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md bg-slatey-50 ring-1 ring-inset ring-ink-200 px-4 py-2.5 text-[13px] text-ink-800">
          <span>Deleted &ldquo;{deleted.rec.title || "Untitled recommendation"}&rdquo;.</span>
          <button
            className="font-medium text-navy-700 hover:underline"
            onClick={() => {
              restore(deleted.rec, deleted.index);
              setDeleted(null);
            }}
          >
            Undo
          </button>
          <button className="ml-auto text-ink-500 hover:text-ink-800" onClick={() => setDeleted(null)}>Dismiss</button>
        </div>
      )}

      <ImportNotice className="mb-4" />

      {shortfalls.length > 0 && (
        <div role="alert" className="mb-4 rounded-md bg-negative-50 ring-1 ring-inset ring-negative-500/30 px-4 py-3 text-[13px] text-ink-800">
          <div className="font-semibold text-negative-600">Approved purchases exceed available cash</div>
          <p className="mt-0.5">
            {shortfalls
              .map((sf) => `${sf.accountName} is short ${formatCurrency(sf.shortfall, reportingCurrency, { compact: true })}`)
              .join("; ")}
            . Reduce a purchase or add a sale in the same account. The final PDF stays locked until this is fixed.
          </p>
        </div>
      )}

      {recs.length > 0 && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-md bg-paper ring-1 ring-inset ring-ink-100 px-4 py-3" data-testid="rec-views">
          <div className="text-[13px] text-ink-700 leading-relaxed max-w-3xl">
            {view === "draft" ? (
              <>
                Showing the <strong>current draft</strong>: the {membership.current.length} recommendation{membership.current.length === 1 ? "" : "s"} in &ldquo;{draft.name}&rdquo;.
                {outside > 0 && <> {outside} more {outside === 1 ? "is" : "are"} outside it (other alternatives or no draft); see all recommendations.</>}
              </>
            ) : (
              <>
                Showing <strong>all {recs.length} recommendations</strong>: {membership.current.length} in &ldquo;{draft.name}&rdquo;, {membership.otherAlternatives.length} in other alternatives and {membership.unassigned.length} in no draft.
              </>
            )}{" "}
            {examplesInView > 0 && (
              <>
                {examplesInView} of {view === "draft" ? "them" : "these"} {examplesInView === 1 ? "is an example" : "are examples"}, listed separately below.{" "}
              </>
            )}
            Changing the view changes no recommendation.
            {view === "draft" && approvedOutside > 0 && (
              <span className="block text-warning-600">
                {approvedOutside} approved recommendation{approvedOutside === 1 ? " isn't" : "s aren't"} in this draft; the final PDF still includes {approvedOutside === 1 ? "it" : "them"}.
              </span>
            )}
            {view === "draft" && unresolvedOutside > 0 && (
              <span className="block text-warning-600">
                {unresolvedOutside} recommendation{unresolvedOutside === 1 ? " outside this draft needs" : "s outside this draft need"} relinking; see all recommendations.
              </span>
            )}
          </div>
          <div role="group" aria-label="Which recommendations to show" className="flex gap-1">
            <Button size="sm" variant={view === "draft" ? "primary" : "secondary"} aria-pressed={view === "draft"} onClick={() => changeView("draft")}>
              Current draft ({membership.current.length})
            </Button>
            <Button size="sm" variant={view === "all" ? "primary" : "secondary"} aria-pressed={view === "all"} onClick={() => changeView("all")}>
              All recommendations ({recs.length})
            </Button>
          </div>
        </div>
      )}

      {withdrawnNotice != null && withdrawnNotice > 0 && (
        <div role="status" className="mb-4 flex flex-wrap items-center gap-x-3 rounded-md bg-slatey-50 ring-1 ring-inset ring-ink-200 px-4 py-2.5 text-[13px] text-ink-800" data-testid="examples-withdrawn">
          <span>
            Removed {withdrawnNotice} example{withdrawnNotice === 1 ? "" : "s"} from the working proposal. The records are kept, and approved versions are unchanged.
          </span>
          <button className="ml-auto text-ink-500 hover:text-ink-800" onClick={() => setWithdrawnNotice(null)}>Dismiss</button>
        </div>
      )}

      <KeepOrMovePanel data={keepOrMove} approvedNow={approvedNow} onKeepCurrent={keepCurrent} />

      {activeExamples.length > 0 && <ActiveExamplesNotice examples={activeExamples} onShow={showExamples} onWithdraw={(ids) => setWithdrawnNotice(withdrawExamples(ids))} />}

      {nonSampleCount > 0 && shown.length === 0 && (
        <EmptyState
          title="Nothing in the current draft yet"
          description={`"${draft.name}" has no recommendations. Add a change on the allocation desk or from Stratovell AI, or see all recommendations.`}
          action={
            <Button variant="secondary" onClick={() => changeView("all")}>
              See all recommendations ({recs.length})
            </Button>
          }
        />
      )}

      {nonSampleCount === 0 ? (
        <EmptyRecommendations onWrite={newRec} />
      ) : (
        shown.length > 0 &&
        (mainShown.length > 0 ? (
          <div className="space-y-3" data-testid="recs-main">
            {mainShown.map(renderCard)}
          </div>
        ) : (
          <p className="rounded-md border border-dashed border-ink-200 px-4 py-3 text-[13px] text-ink-600" data-testid="recs-main-empty">
            No Claude or advisor recommendations {view === "draft" ? "in this draft" : "yet"}. Run an analysis in Stratovell AI and add the drafts you choose, or write your own.
          </p>
        ))
      )}

      {runExamplesShown.length > 0 && (
        <section className="mt-6 space-y-3" data-testid="run-examples" aria-labelledby="run-examples-heading">
          <div>
            <h2 id="run-examples-heading" className="text-sm font-semibold text-ink-900">
              Scripted and test examples ({runExamplesShown.length})
            </h2>
            <p className="text-[13px] text-ink-600">Prepared by the scripted demonstration or the test provider, and added by you. They show the workflow; they aren&apos;t Claude&apos;s analysis of this client.</p>
          </div>
          {runExamplesShown.map(renderCard)}
        </section>
      )}

      {samplesShown.length > 0 && (
        <details className="mt-6" data-testid="saved-examples" open={samplesOpen} onToggle={(e) => setSamplesOpen((e.target as HTMLDetailsElement).open)}>
          <summary className="cursor-pointer text-sm font-semibold text-ink-900" data-testid="saved-examples-summary">
            Saved examples ({samplesShown.length})
          </summary>
          <div className="mt-3 space-y-3">
            <SampleRecommendationsNotice count={samplesShown.length} />
            {samplesShown.map(renderCard)}
          </div>
        </details>
      )}

      <Drawer open={!!editing} onClose={() => setEditing(null)} title="Edit recommendation">
        {editing && (
          <RecForm
            value={editing}
            wasApproved={!!recs.find((x) => x.id === editing.id)?.approvedByAdvisor}
            onChange={(p) => setEditing({ ...editing, ...p })}
            onSave={() => {
              // A Keep current is approved only with its reason.
              const unreasoned = isKeepCurrent(editing!) && !hasReason(editing!);
              const joins = joinsOpenDraft(editing!.id, recs, alternatives);
              upsert({ ...editing!, ...(unreasoned ? { approvedByAdvisor: false, status: editing!.status === "approved" ? "draft" : editing!.status } : {}), updatedAt: todayIso() });
              // Task 9: a recommendation written here is part of the working proposal (not approved by joining it).
              if (joins) setDraftMember(editing!.id, true);
              rememberSaved(editing!.id);
              setEditing(null);
            }}
            onRemove={() => {
              const existing = recs.find((x) => x.id === editing.id);
              if (existing) deleteRec(existing);
              setEditing(null);
            }}
          />
        )}
      </Drawer>
    </>
  );
}

function RecForm({
  value,
  wasApproved,
  onChange,
  onSave,
  onRemove,
}: {
  value: Recommendation;
  wasApproved: boolean;
  onChange: (p: Partial<Recommendation>) => void;
  onSave: () => void;
  onRemove: () => void;
}) {
  const { holdings, reportingCurrency } = useNormalizedHoldings();
  const fxRates = useAtlasStore((s) => s.fxRates);
  const now = useFxNow();
  const fx = React.useMemo(() => ({ reportingCurrency, rates: fxRates, now }), [reportingCurrency, fxRates, now]);
  const accounts = useAtlasStore((s) => s.accounts);
  const accountById = React.useMemo(
    () => Object.fromEntries(accounts.map((a) => [a.id, a])),
    [accounts]
  );
  const savedRecs = useAtlasStore((s) => s.recommendations);
  const sourceDocuments = useAtlasStore((s) => s.sourceDocuments);
  // Live: the edited recommendation (not yet saved) simulated with the
  // complete engine; its saved version is replaced by id, never added twice.
  const preview = React.useMemo(
    () => previewRecommendation({ rec: value, holdings, recommendations: savedRecs, accounts, fx, sourceDocuments }),
    [value, holdings, savedRecs, accounts, fx, sourceDocuments]
  );
  const targetSet = value.proposedValue != null;
  const keep = isKeepCurrent(value);
  // An account-only recommendation whose account was removed: shown, so None can clear it.
  const removedAccountOnly = !value.relatedHoldingId && !!value.relatedAccountId && !accountById[value.relatedAccountId];

  return (
    <div className="space-y-3">
      <Label>Title</Label>
      <Input value={value.title} onChange={(e) => onChange({ title: e.target.value })} />
      <Label>Type</Label>
      <Select value={value.type} onChange={(e) => onChange({ type: e.target.value as RecommendationType })}>
        {TYPES.map((t) => <option key={t} value={t}>{t.replace(/_/g, " ")}</option>)}
      </Select>
      <Label>Status</Label>
      <Select value={value.status} onChange={(e) => onChange({ status: e.target.value as RecommendationStatus })}>
        {STATUSES.map((s) => <option key={s} value={s}>{s.replace("_", " ")}</option>)}
      </Select>
      <Label>Priority</Label>
      <Select value={value.priority} onChange={(e) => onChange({ priority: e.target.value as Recommendation["priority"] })}>
        <option value="low">Low</option>
        <option value="medium">Medium</option>
        <option value="high">High</option>
      </Select>
      <RecCurrencyField value={value} fx={fx} onChange={(next) => onChange(next)} />

      <div className="border-t border-ink-100 pt-3">
        <Label>Linked holding</Label>
        <Select
          value={value.relatedHoldingId ?? (removedAccountOnly ? REMOVED_ACCOUNT : "")}
          onChange={(e) => {
            if (e.target.value === REMOVED_ACCOUNT) return;
            // Holding and account links change together (engines/recommendationLinks).
            onChange(linkToHolding(value, e.target.value || undefined, { holdings, accounts }));
          }}
        >
          <option value="">— None (advisory only) —</option>
          {value.relatedHoldingId && !holdings.some((h) => h.id === value.relatedHoldingId) && (
            <option value={value.relatedHoldingId}>Removed holding ({value.relatedHoldingId}): choose a current one or None</option>
          )}
          {removedAccountOnly && <option value={REMOVED_ACCOUNT}>Removed account ({value.relatedAccountId}): choose a holding or None</option>}
          {holdings.map((h) => {
            const acct = accountById[h.accountId];
            return (
              <option key={h.id} value={h.id}>
                {h.assetName} {h.identifier ? `(${h.identifier.value})` : ""} · {acct?.name ?? "—"}
              </option>
            );
          })}
        </Select>

        <div className="grid grid-cols-2 gap-3 mt-3">
          <div>
            <Label>Action amount (optional)</Label>
            <div className="flex gap-1.5">
              <Input
                type="number"
                value={value.actionAmount ?? ""}
                onChange={(e) =>
                  onChange({ actionAmount: e.target.value === "" ? undefined : Number(e.target.value) })
                }
                placeholder={
                  value.actionAmountUnit === "percent"
                    ? "e.g. 40 for 40%"
                    : value.type === "rebalance"
                    ? "Signed (negative trims)"
                    : "e.g. 50000"
                }
                disabled={(!value.relatedHoldingId && value.type !== "buy") || targetSet}
                aria-label="Action amount"
              />
              <Select
                className="w-20"
                value={value.actionAmountUnit ?? "amount"}
                onChange={(e) =>
                  onChange({ actionAmountUnit: e.target.value as "amount" | "percent" })
                }
                aria-label="Action amount unit"
              >
                <option value="amount">{value.currency}</option>
                <option value="percent">%</option>
              </Select>
            </div>
            <div className={`text-2xs mt-1 ${targetSet ? "text-warning-600 font-medium" : "text-ink-500"}`} data-testid="action-amount-note">
              {targetSet
                ? "Ignored while a target value is set: the target takes precedence. Clear the target to use an action amount."
                : value.actionAmountUnit === "percent"
                ? "Percent of the linked holding's current value."
                : `Absolute amount in ${value.currency}.`}
            </div>
          </div>
          <div>
            <Label>Proposed value (override)</Label>
            <Input
              type="number"
              value={value.proposedValue ?? ""}
              onChange={(e) =>
                onChange({ proposedValue: e.target.value === "" ? undefined : Number(e.target.value) })
              }
              placeholder="e.g. 0 to fully sell"
              disabled={!value.relatedHoldingId}
              aria-label="Proposed value"
            />
            <div className="text-2xs text-ink-500 mt-1">
              In {value.currency}. Wins over the action amount if both are set.
            </div>
          </div>
        </div>

        <div className="mt-3">
          <RecPreview preview={preview} taxFacts={actionTaxFacts(value, { holdings, accounts, preview })} />
        </div>
      </div>

      <Label>{keep ? "Reason for keeping the current holdings (required)" : "Rationale"}</Label>
      <Textarea rows={4} value={value.rationale} onChange={(e) => onChange({ rationale: e.target.value })} aria-label={keep ? "Reason for keeping the current holdings" : "Rationale"} />
      {keep && (
        <div className="text-2xs text-ink-500" data-testid="keep-current-note">
          A proposal that keeps the current holdings: no holding or cash changes. The reason is printed first in the proposal. It can&apos;t be approved
          without one, or issued beside approved changes.
        </div>
      )}
      <Label>Client benefit</Label>
      <Textarea rows={2} value={value.clientBenefit ?? ""} onChange={(e) => onChange({ clientBenefit: e.target.value })} />
      <Label>Risk / tradeoff</Label>
      <Textarea rows={2} value={value.riskTradeoff ?? ""} onChange={(e) => onChange({ riskTradeoff: e.target.value })} />
      <Label>Tax note</Label>
      <Textarea rows={2} value={value.taxNote ?? ""} onChange={(e) => onChange({ taxNote: e.target.value })} />
      <Label>Implementation step</Label>
      <Textarea rows={2} value={value.implementationStep ?? ""} onChange={(e) => onChange({ implementationStep: e.target.value })} />
      <div className="border-t border-ink-100 pt-3 space-y-2">
        <label className="flex items-start gap-2 text-[13px]">
          <input
            type="checkbox"
            className="mt-0.5"
            checked={value.approvedByAdvisor && !(keep && !hasReason(value))}
            disabled={keep && !hasReason(value)}
            onChange={(e) => onChange({ approvedByAdvisor: e.target.checked })}
          />
          <div>
            <div className="font-medium text-ink-900">Advisor approved</div>
            <div className="text-2xs text-ink-500">
              Approving applies this recommendation to the Before / After allocation immediately.
              {wasApproved && " Changing its amounts, currency, linked holding or type clears the approval when you save; approve it again afterwards."}
            </div>
          </div>
        </label>
        <label className="flex items-start gap-2 text-[13px]">
          <input
            type="checkbox"
            className="mt-0.5"
            checked={value.includeInPdf}
            onChange={(e) => onChange({ includeInPdf: e.target.checked })}
          />
          <div>
            <div className="font-medium text-ink-900">Include in client PDF</div>
            <div className="text-2xs text-ink-500">Adds this recommendation's prose to the Recommendations section. Independent of the math toggle above.</div>
          </div>
        </label>
      </div>
      <div className="flex gap-2 pt-3 border-t border-ink-100">
        <Button onClick={onSave}>Save</Button>
        <Button variant="ghost" onClick={onRemove}>Delete</Button>
      </div>
    </div>
  );
}

/**
 * #119 (review finding 4): an approved strategy whose scope, brief, holdings or rates changed since it was decided
 * blocks a new version and the final PDF until the advisor re-reviews it with a note (or prepares a new proposal).
 * Recording a re-review never runs the Copilot or changes the strategy's weights; earlier versions keep their frozen copy.
 */
/**
 * PR 6b: why an allocation decision is exploratory (Claude marked it incomplete, or Stratovell couldn't evaluate part of
 * it), on its strategy and on each of its actions. It is shown for review and never approved.
 */
function ExploratoryNote({ r }: { r: Recommendation }) {
  const recs = useAtlasStore((s) => s.recommendations);
  const strategy = r.allocationStrategy ? r : recs.find((x) => r.allocationLeg && x.allocationStrategy?.groupIds.includes(r.allocationLeg.groupId));
  const x = strategy?.allocationStrategy?.exploratory;
  const client = useAtlasStore((s) => s.client);
  // PR 6c-1: what each new candidate in the decision still needs (computed; the advisor's review clears it).
  const groups = new Set(strategy?.allocationStrategy?.groupIds ?? (r.allocationLeg ? [r.allocationLeg.groupId] : []));
  // PR 6c-2: a candidate's own card holds its review panel, so only the decision's other candidates are listed here.
  const candidates = recs.filter((c) => c.id !== r.id && c.destination?.candidate && c.allocationLeg && groups.has(c.allocationLeg.groupId)).map((c) => ({ id: c.id, name: c.destination!.name, gaps: candidateGaps(c, client) })).filter((c) => c.gaps.length > 0);
  return (
    <div role="note" className="mt-2 rounded-md bg-warning-50 px-3 py-2 text-[13px] text-ink-800 ring-1 ring-inset ring-warning-500/40" data-testid="rec-exploratory">
      <p>
        <span className="font-medium">Exploratory, not approvable.</span>{" "}
        {r.allocationStrategy ? "This decision" : "This action belongs to a decision that"} can be reviewed but can&apos;t be approved as part of a complete proposal.{" "}
        {x ? "Prepare a new allocation proposal once the facts are complete." : "It becomes executable once each new candidate is reviewed."}
      </p>
      {candidates.length > 0 && (
        <ul className="mt-1 list-disc pl-5 text-ink-700" data-testid="rec-candidate-gaps">
          {candidates.map((c) => (
            <li key={c.id}>
              New candidate {c.name}: {c.gaps.join(" ")}{" "}
              <a
                href={`#candidate-review-${c.id}`}
                onClick={(e) => {
                  e.preventDefault();
                  focusAnchor(`candidate-review-${c.id}`);
                }}
                className="font-medium text-navy-700 hover:underline"
                data-testid="rec-candidate-review-link"
              >
                Review it
              </a>
            </li>
          ))}
        </ul>
      )}
      {x && (x.claude || x.stratovell.length > 0) && (
        <ul className="mt-1 list-disc pl-5 text-ink-700">
          {x.claude && <li>Claude marked it incomplete: {x.claude}</li>}
          {x.stratovell.map((reason) => (
            <li key={reason}>Stratovell couldn&apos;t evaluate {reason}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

function StrategyReReview({ id, changes, anchor }: { id: string; changes: string[]; anchor: boolean }) {
  const review = useAtlasStore((s) => s.reviewAllocationStrategy);
  const [note, setNote] = React.useState("");
  return (
    // Task 7b: the next step "Re-review allocation strategies whose facts changed" opens the first one at its note.
    <div id={anchor ? "strategy-rereview" : undefined} className="mt-2 scroll-mt-24 rounded-md bg-warning-50 ring-1 ring-inset ring-warning-500/30 px-3 py-2 text-[13px]" data-testid="rec-allocation-stale">
      <p className="text-warning-600">
        Since this strategy was decided: {changes.join(", ")} changed. Re-review it against the current facts before a new version or the final PDF, or prepare a new allocation proposal.
      </p>
      <Label htmlFor={`rereview-${id}`} className="mt-2 block">What you reviewed</Label>
      <Textarea id={`rereview-${id}`} data-resolve rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="For example: the client's objectives changed; the proposed mix still fits because…" />
      <Button size="sm" className="mt-2" disabled={!note.trim()} onClick={() => { review(id, note); setNote(""); }} data-testid="rec-allocation-rereview">
        Record re-review
      </Button>
    </div>
  );
}
