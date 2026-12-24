"use client";

import * as React from "react";
import { holdingsFromIncompleteImports } from "@/engines/importCompleteness";
import { linkTargets, linksNeedingReview, unresolvedRecommendationLinks } from "@/engines/recommendationLinks";
import { ImportNotice, IncompleteImportTag } from "@/components/import/ImportNotice";
import Link from "next/link";
import { Ban, Bot, CheckCircle2, ChevronRight, Plus, RotateCcw, Trash2 } from "lucide-react";
import { useAtlasStore } from "@/store/useStore";
import { ClientOnly } from "@/components/layout/ClientOnly";
import { PageHeader } from "@/components/ui/Section";
import { Embedded } from "@/components/ui/stageContext";
import { Card, CardBody } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Label, Textarea } from "@/components/ui/Input";
import { EmptyState } from "@/components/ui/EmptyState";
import { Drawer } from "@/components/ui/Drawer";
import { ReasonPicker } from "@/components/ui/ReasonPicker";
import type { Recommendation } from "@/domain/types";
import { typeLabel } from "@/domain/recommendationTypes";
import { proposedCashShortfalls } from "@/engines/proposalEngine";
import { useNormalizedHoldings } from "@/hooks/useNormalizedHoldings";
import { useFxNow } from "@/hooks/useFxNow";
import { useLatestVersion } from "@/hooks/useLatestVersion";
import { newRecommendation } from "@/engines/recommendationAmounts";
import { hasReason, isKeepCurrent, keepCurrentDraft } from "@/engines/keepCurrent";
import { compareKeepAndMove, versionFigures } from "@/engines/keepOrMove";
import { KeepOrMovePanel } from "@/components/recommendations/KeepOrMovePanel";
import { draftMembership, joinsOpenDraft, restatementMessage } from "@/engines/allocationDesk";
import { strategiesNeedingReview } from "@/engines/allocationBasis";
import { ASSET_CLASS_LABELS } from "@/domain/assetTaxonomy";
import { cn } from "@/utils/cn";
import { describeFunding, summarizePreview } from "@/components/recommendations/recEffect";
import { previewRecommendation } from "@/engines/recommendationPreview";
import { actionTaxFacts } from "@/engines/actionTaxFacts";
import { TaxFactsNote } from "@/components/recommendations/TaxFactsNote";
import { exampleKind, originLabel } from "@/engines/recommendationOrigin";
import { actionShareReferences, referenceWarning } from "@/copilot/shareReferences";
import { bulkApproval } from "@/engines/bulkApproval";
import { approvalRestriction, candidateGaps, isExploratory } from "@/engines/allocationProposal";
import { CandidateReview } from "@/components/recommendations/CandidateReview";
import { focusAnchor } from "@/components/engagement/StageNav";
import { ActiveExamplesNotice } from "@/components/recommendations/ExampleSections";
import { EmptyRecommendations, NEW_RECOMMENDATION_EVENT, SampleRecommendationsNotice } from "@/components/recommendations/EmptyRecommendations";
import { CurrencyReviewPanel } from "@/components/recommendations/CurrencyReviewPanel";
import { RecForm, statusAfterApproval } from "@/components/recommendations/RecForm";
import { TradeGroupCard } from "@/components/recommendations/TradeGroupCard";
import { tradeGroups } from "@/engines/recommendationGroups";
import { groupProblem, owningProposalIds, tradeGroupMembers, tradeGroupOf } from "@/engines/tradeGroupIntegrity";
import { groupPaper } from "@/engines/groupPaper";
import { IncludeAllEligible } from "@/components/recommendations/IncludeAllEligible";
import { versionHistory, versionOfRecommendation } from "@/engines/proposalScope";
import { ClaudeWorkNote } from "@/components/proposal/ClaudeWorkNote";
import { NewProposalStartedNotice, StartNewProposal, useNewProposalOffer, type NewProposalStarted } from "@/components/recommendations/StartNewProposal";
import { MoreActions, MoreActionsItem } from "@/components/recommendations/MoreActions";
import { ApproveVersion } from "@/components/recommendations/ApproveVersion";
import { HeldNote } from "@/components/recommendations/HeldNote";
import { confirmHeldEdits, groupReasonEdits, stillHeld } from "@/engines/clientWording";
import { sectionHref } from "@/lib/legacyRoutes";
import { formatCurrency, formatTimestampDate, todayIso, weightsText } from "@/utils/formatting";

const REJECT_REASONS = ["Client declined", "Not suitable", "Tax impact too high", "Timing"];

export default function RecommendationsPage() {
  return (
    <ClientOnly>
      <Inner />
    </ClientOnly>
  );
}

function Inner() {
  const embedded = React.useContext(Embedded);
  const newProposalOffer = useNewProposalOffer();
  const recs = useAtlasStore((s) => s.recommendations);
  const accounts = useAtlasStore((s) => s.accounts);
  const upsert = useAtlasStore((s) => s.upsertRecommendation);
  const setGroupApproval = useAtlasStore((s) => s.setTradeGroupApproval);
  const [groupRefusal, setGroupRefusal] = React.useState<{ groupId: string; reasons: string[] } | null>(null);
  const fxRates = useAtlasStore((s) => s.fxRates);
  const { holdings: normalized, reportingCurrency } = useNormalizedHoldings();
  const now = useFxNow();
  // Final polish P2: once an approved version matches the workspace, no approval instruction remains on this page.
  // Codex review of #181: from the one shared definition (the next action and the pill read it too), which follows
  // every input the version froze, not only the recommendations.
  const latestVersion = useLatestVersion();
  const snapshots = useAtlasStore((s) => s.snapshots);
  const approvedCurrent = latestVersion?.current ? latestVersion : null;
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
  const isRejected = (r: Recommendation) => r.status === "excluded";
  const rejectRec = useAtlasStore((s) => s.rejectRecommendation);
  const reopenRec = useAtlasStore((s) => s.reopenRecommendation);
  const [rejecting, setRejecting] = React.useState<string | null>(null);
  // FINAL_UI_UX_POLISH_PLAN.md 8a: recommendations rejected on this visit, with the alternative they were rejected from
  // and the place each held in it (-1 if none). They stay in view, marked rejected, so Reopen is one click and puts each
  // back where it was (Codex review of 856a175: only while that alternative is still the working draft).
  const [rejectedHere, setRejectedHere] = React.useState<ReadonlyMap<string, { draftId: string; at: number }>>(() => new Map());
  function rejectOnCard(id: string) {
    const { workingDraft } = useAtlasStore.getState();
    const place = { draftId: workingDraft.id, at: workingDraft.memberIds.indexOf(id) };
    rejectRec(id);
    setRejectedHere((m) => new Map(m).set(id, place));
  }
  function reopenOnCard(id: string) {
    const place = rejectedHere.get(id);
    reopenRec(id, place && place.at >= 0 ? { intoWorkingProposal: { draftId: place.draftId, at: place.at } } : undefined);
    setRejectedHere((m) => {
      const next = new Map(m);
      next.delete(id);
      return next;
    });
    if (rejecting === id) setRejecting(null);
  }
  // Rejected ones sink to the bottom; otherwise keep the advisor's order.
  const ordered = React.useMemo(() => [...recs.filter((r) => !isRejected(r)), ...recs.filter(isRejected)], [recs]);
  const [newProposal, setNewProposal] = React.useState<NewProposalStarted | null>(null);
  const [versionNotice, setVersionNotice] = React.useState<{ version: number; approved: number } | null>(null);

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
  const shown = view === "draft" ? ordered.filter((r) => inDraft.has(r.id) || r.id === saved || rejectedHere.has(r.id)) : ordered;
  // FINAL_UI_UX_POLISH_PLAN.md 8k: an approved version's recommendations, once set aside (in no alternative and not
  // approved), are that version's history: listed apart, collapsed, never in the working list or its bulk actions.
  // Codex review of 926f804 (P2): a record readiness still sends here to relink, reject or delete stays in the list.
  const history = React.useMemo(() => {
    const needsFix = new Set(linksNeedingReview({ recommendations: recs, holdings: rawHoldings, accounts }).map((l) => l.recommendationId));
    // Codex review of a719e27 (P2): a version's recommendation rejected on this visit keeps its card (Reopen, Add a reason).
    for (const id of rejectedHere.keys()) needsFix.add(id);
    return versionHistory(recs.filter((r) => exampleKind(r) == null), [draft, ...alternatives], snapshots, needsFix);
  }, [recs, rawHoldings, accounts, draft, alternatives, snapshots, rejectedHere]);
  const historyShown = history.groups;
  // #113: Claude and advisor recommendations (and records whose origin wasn't recorded) fill the list; examples are
  // kept apart: scripted and test examples in their own section, prewritten samples under a collapsed Saved examples.
  const mainShown = shown.filter((r) => exampleKind(r) == null && (!history.ids.has(r.id) || r.id === saved));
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
  // REPEAT_PROPOSALS.md: an approved version's own actions outside the draft block the next version; other approvals
  // outside it are still issued as before.
  const frozenIds = React.useMemo(() => versionOfRecommendation(snapshots), [snapshots]);
  const approvedOutsideAll = recs.filter((r) => r.approvedByAdvisor && !inDraft.has(r.id));
  const versionOutside = approvedOutsideAll.filter((r) => frozenIds.has(r.id)).length;
  const approvedOutside = approvedOutsideAll.length - versionOutside;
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
  // Task 4: the Proposal stage's "Build it myself" opens this same editor. The listener keeps the latest handler.
  const newRecRef = React.useRef(newRec);
  newRecRef.current = newRec;
  React.useEffect(() => {
    const open = () => newRecRef.current();
    window.addEventListener(NEW_RECOMMENDATION_EVENT, open);
    return () => window.removeEventListener(NEW_RECOMMENDATION_EVENT, open);
  }, []);
  // Keep current or Move toward my model, on the working draft's scope, model and funding rules.
  const keepOrMove = React.useMemo(
    () => compareKeepAndMove({ holdings: normalized, accounts, recommendations: recs, draft: activeDraft, fx }),
    [normalized, accounts, recs, activeDraft, fx]
  );
  // 8l (Codex reviews of a719e27 and c248dfc): the approval dialog's figures, over the records its approval plan
  // approves, on the alternative the version will save.
  const figuresFor = React.useCallback(
    (planned: Recommendation[]) => versionFigures({ holdings: normalized, accounts, recommendations: planned, draft: activeDraft, alternatives, fx }),
    [normalized, accounts, activeDraft, alternatives, fx]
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

  // Final usability task 3: one row per recommendation. The row carries what the advisor decides on (approval, whether
  // its explanation is shown to the client, Edit) and everything that blocks it; the rest is under Details.
  function setApproved(r: Recommendation, approved: boolean) {
    // A trade group is approved (or unapproved) as a whole (D2), read from the complete set in one write (Codex review of
    // 29264cb). Approving never changes what the client sees.
    const g = tradeGroupOf(r, recs);
    if (g) return approveGroup(g, approved);
    upsert({ ...r, approvedByAdvisor: approved, status: statusAfterApproval(r, approved) });
  }
  function approveGroup(groupId: string, approved: boolean) {
    const res = setGroupApproval(groupId, approved);
    setGroupRefusal(res.ok ? null : { groupId, reasons: res.reasons });
  }
  /** Why a pending record can't be approved now, in its row's words, or null. */
  function blockedOf(r: Recommendation): string | null {
    if (r.approvedByAdvisor) return null;
    if (isExploratory(r, recs, client)) return "Exploratory: it can't be approved as part of a complete proposal";
    if (restrictionOf(r)) return "Restricted: the client's restrictions don't allow this purchase";
    if (restatementMessage(r)) return "Enter an explicit amount first";
    if (isKeepCurrent(r) && !hasReason(r)) return "Add the reason for keeping the current holdings first";
    return null;
  }
  // Final polish P1: Claude's implementation groups as one decision each, from the shared engines (tradeGroups, groupPaper).
  const groups = React.useMemo(() => tradeGroups(mainShown, { holdings: rawHoldings, accounts }), [mainShown, rawHoldings, accounts]);
  const groupOfRec = React.useMemo(() => new Map(groups.flatMap((g) => g.legs.map((l) => [l.id, g] as const))), [groups]);
  // Whether a group can be approved is judged on all its trades, whatever this view shows (tradeGroupIntegrity).
  const allMembers = React.useMemo(() => tradeGroupMembers(recs), [recs]);
  const papers = React.useMemo(() => {
    const inputs = { holdings: normalized, accounts, recommendations: recs, draft: activeDraft, fx: { reportingCurrency, rates: fxRates }, client };
    return new Map(
      groups.map((g) => {
        try {
          return [g.groupId, groupPaper(inputs, g.legs, { classifications })] as const;
        } catch {
          return [g.groupId, null] as const;
        }
      })
    );
  }, [groups, normalized, accounts, recs, activeDraft, reportingCurrency, fxRates, client, classifications]);
  const money = (n: number | null) => (n == null ? "\u2014" : formatCurrency(n, reportingCurrency, { minimumFractionDigits: 0 }));
  function renderMain(r: Recommendation) {
    const g = groupOfRec.get(r.id);
    if (!g || isRejected(r)) return renderCard(r);
    if (g.legs.find((l) => !isRejected(l))?.id !== r.id) return null;
    const refusal = groupRefusal?.groupId === g.groupId ? groupRefusal.reasons.join(" ") : null;
    // Acceptance run and Codex review of 0338a02: in either view the group is also judged against the proposal it belongs to
    // (the shared rule), so a group with a trade outside it (rejected and reopened, or taken out on the desk) says so
    // instead of offering Approve.
    const members = allMembers.get(g.groupId) ?? g.legs;
    const blocked = groupProblem(members, owningProposalIds(members, [draft, ...alternatives])) ?? g.legs.map(blockedOf).find(Boolean) ?? refusal;
    return (
      <TradeGroupCard
        key={g.groupId}
        index={groups.indexOf(g) + 1}
        group={g}
        paper={papers.get(g.groupId) ?? null}
        money={money}
        blocked={blocked}
        onApprove={(approved) => approveGroup(g.groupId, approved)}
        onShow={(shown) => {
          for (const leg of g.legs) upsert({ ...leg, includeInPdf: shown });
        }}
        trades={() => g.legs.map(renderCard)}
        note={(() => {
          // UI polish PR 4 (8g): the card shows the reason of its first leg that has one (TradeGroupCard), so the note
          // and its Edit follow that leg; once it is edited, the card's reason and the note agree.
          const lead = g.legs.find((l) => l.rationale?.trim());
          return lead && !isRejected(lead) && stillHeld([lead.rationale], lead).length > 0 ? <HeldNote rec={lead} onEdit={() => setEditing(lead)} onConfirm={() => confirmHeld(lead)} /> : null;
        })()}
      />
    );
  }
  // Release candidate: the advisor's confirmation of a held figure's source reaches the group's other legs that hold it.
  function confirmHeld(lead: Recommendation) {
    for (const r of confirmHeldEdits(lead, recs)) upsert({ ...r, updatedAt: todayIso() });
  }
  function renderCard(r: Recommendation) {
    const rejected = isRejected(r);
    const preview = previews[r.id];
    const effect = summarizePreview(preview);
    const focused = focus.has(r.id);
    const justSaved = r.id === saved;
    const exploratory = isExploratory(r, recs, client);
    const restriction = restrictionOf(r);
    const blocked = blockedOf(r);
    const title = r.title || "Untitled recommendation";
    return (
      <Card
        key={r.id}
        id={`rec-${r.id}`}
        tabIndex={-1}
        data-testid={justSaved ? "rec-saved" : focused ? "rec-focused" : undefined}
        data-approved={r.approvedByAdvisor ? "true" : "false"}
        className={cn(
          "scroll-mt-4 border-l-4 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-navy-500",
          rejected ? "border-l-ink-200 opacity-80 bg-slatey-50" : r.approvedByAdvisor ? "border-l-positive-500" : "border-l-gold-400",
          (focused || justSaved) && "ring-2 ring-navy-300"
        )}
      >
        <CardBody className="px-4 py-3 sm:px-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
            {!rejected && (
              <label
                className={cn("flex min-h-11 shrink-0 items-center gap-2 text-[13px] font-medium sm:min-h-0 sm:pt-1", blocked ? "cursor-not-allowed text-ink-400" : "cursor-pointer text-ink-800")}
                title={blocked ?? undefined}
                data-testid="rec-approve"
              >
                <input
                  type="checkbox"
                  className="h-5 w-5 accent-positive-600"
                  checked={r.approvedByAdvisor}
                  disabled={!!blocked}
                  aria-label={`Approve “${title}”`}
                  onChange={(e) => setApproved(r, e.target.checked)}
                />
                <span className="sm:sr-only">Approved</span>
              </label>
            )}
            <div className="min-w-0 flex-1">
              <h4 className={`font-serif text-[17px] leading-snug ${rejected ? "text-ink-500 line-through decoration-ink-300" : "text-ink-900"}`}>{title}</h4>
              <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-ink-600">
                {justSaved ? <Badge tone="navy">Just saved</Badge> : focused && <Badge tone="navy">Just added</Badge>}
                {rejected && <Badge tone="negative">Rejected</Badge>}
                <span data-testid="rec-type-label">{typeLabel(r.type)}</span>
                <Badge tone={originLabel(r).tone} title={originLabel(r).detail} data-testid="rec-origin">
                  {originLabel(r).label}
                </Badge>
                {view === "all" && <Badge tone="neutral">{inDraft.has(r.id) ? `In ${draft.name}` : alternatives.find((a) => a.memberIds.includes(r.id))?.name ? `In ${alternatives.find((a) => a.memberIds.includes(r.id))!.name}` : "In no draft"}</Badge>}
                {r.relatedHoldingId && fromIncomplete.has(r.relatedHoldingId) && <IncompleteImportTag />}
                {unresolved.has(r.id) && (
                  <Badge tone="warning" title="Relink it to a current holding or account, reject it or delete it. The final PDF waits for this review.">
                    Linked {linkTargets(unresolved.get(r.id)!)} removed: review
                  </Badge>
                )}
              </div>
              {!rejected && (
                <p className="mt-1 text-[13px] text-ink-700 tabular" data-testid="rec-row-effect">
                  {effect.position ? `This recommendation alone: ${effect.position}` : effect.headline}
                </p>
              )}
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
              {/* #123 (live Claude web test): share labels a returned draft left that couldn't be matched, flagged until edited. */}
              {actionShareReferences(r).length > 0 && (
                <p role="note" className="mt-1 rounded bg-warning-50 px-2 py-1 text-[13px] text-ink-800 ring-1 ring-inset ring-warning-500/40" data-testid="rec-unresolved-refs">
                  <span className="font-medium">{referenceWarning(actionShareReferences(r)).lead}</span> {referenceWarning(actionShareReferences(r)).detail}
                </p>
              )}
              {/* PR 6b: an exploratory decision is shown for review and never approved. */}
              {exploratory && <ExploratoryNote r={r} />}
              {restriction && (
                <p role="note" className="mt-2 rounded-md bg-warning-50 px-3 py-2 text-[13px] text-ink-800 ring-1 ring-inset ring-warning-500/40" data-testid="rec-restricted">
                  <span className="font-medium">Restricted, not approvable.</span> {restriction} Remove that purchase from the proposal, or correct what&apos;s recorded.
                </p>
              )}
              {r.allocationStrategy && staleStrategies.has(r.id) && <StrategyReReview id={r.id} changes={staleStrategies.get(r.id)!} anchor={r.id === staleStrategies.keys().next().value} />}
              {!rejected && (
                <CurrencyReviewPanel rec={r} fx={fx} onResolve={(next) => upsert({ ...next, updatedAt: todayIso() })} onEdit={() => setEditing(r)} />
              )}
              {!rejected && <HeldNote rec={r} onEdit={() => setEditing(r)} onConfirm={() => confirmHeld(r)} />}
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2 sm:shrink-0 sm:flex-col sm:items-end">
              {!rejected && (
                <label className="flex min-h-11 cursor-pointer items-center gap-2 text-[13px] text-ink-700 sm:min-h-0" data-testid="rec-client-facing">
                  <input type="checkbox" className="h-4 w-4 accent-navy-700" checked={r.includeInPdf} onChange={(e) => upsert({ ...r, includeInPdf: e.target.checked })} />
                  Show in client proposal
                </label>
              )}
              {rejected ? (
                <>
                  <Button size="sm" variant="secondary" className="min-h-11 sm:min-h-0" iconLeft={<RotateCcw className="h-3.5 w-3.5" />} onClick={() => reopenOnCard(r.id)} data-testid="rec-reopen">
                    Reopen
                  </Button>
                  {!r.rejectionReason && rejecting !== r.id && (
                    <Button size="sm" variant="ghost" className="min-h-11 sm:min-h-0" onClick={() => setRejecting(r.id)} data-testid="rec-reject-reason">
                      Add a reason
                    </Button>
                  )}
                </>
              ) : (
                <>
                  <Button size="sm" variant="secondary" className="min-h-11 sm:min-h-0" onClick={() => setEditing(r)} aria-label={`Edit “${title}”`}>
                    Edit
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="min-h-11 text-negative-600 hover:bg-negative-50 sm:min-h-0"
                    aria-label={`Reject ${r.title}`}
                    iconLeft={<Ban className="h-3.5 w-3.5" />}
                    onClick={() => rejectOnCard(r.id)}
                    data-testid="rec-reject"
                  >
                    Reject
                  </Button>
                </>
              )}
            </div>
          </div>
          {/* PR 6c-2: the advisor's review of a new candidate, the only thing that makes it executable. Full card width. */}
          {!rejected && r.destination?.candidate && <CandidateReview rec={r} />}
          <details className="group/details mt-2" data-testid="rec-details">
            <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-1 text-[13px] font-medium text-navy-700 hover:underline sm:min-h-0 [&::-webkit-details-marker]:hidden">
              <ChevronRight className="h-4 w-4 transition-transform group-open/details:rotate-90" aria-hidden />
              Details
            </summary>
            <div className="mt-2 space-y-2 border-t border-ink-100 pt-2">
              <p className="text-sm text-ink-600 leading-relaxed">{r.rationale}</p>
              <p className="text-[12px] text-ink-500">{r.priority[0].toUpperCase() + r.priority.slice(1)} priority.{r.includeInPdf ? " Its explanation is shown in the client proposal." : " Its explanation appears only in the advisor record."}</p>
              {/* #119: an allocation strategy's weights, labelled as a judgment; what approved actions achieve is shown with the version. */}
              {r.allocationStrategy && (
                <p className="text-[13px] text-ink-700" data-testid="rec-allocation-strategy">
                  <span className="font-medium">{r.allocationStrategy.outcome === "maintain" ? "Keeps the current mix" : "Proposed mix"} (a judgment, not a calculated result):</span>{" "}
                  {weightsText(r.allocationStrategy.proposedWeights, (c) => ASSET_CLASS_LABELS[c] ?? c)}
                  <span className="text-ink-500">
                    {" "}
                    (when proposed: {weightsText(r.allocationStrategy.currentWeights, (c) => ASSET_CLASS_LABELS[c] ?? c)}). Its implementation is the separate actions you approve; the version shows what they achieve.
                  </span>
                </p>
              )}
              {r.allocationStrategy?.reviews?.length ? (
                <p className="text-[12px] text-ink-500" data-testid="rec-allocation-reviews">
                  Re-reviewed {r.allocationStrategy.reviews.length === 1 ? "once" : `${r.allocationStrategy.reviews.length} times`}; last {formatTimestampDate(r.allocationStrategy.reviews[r.allocationStrategy.reviews.length - 1].at)}: {r.allocationStrategy.reviews[r.allocationStrategy.reviews.length - 1].note}
                </p>
              ) : null}
              {!rejected && (
                <div
                  data-testid="rec-card-effect"
                  className={`text-[12px] tabular px-2.5 py-1.5 rounded-md inline-block space-y-0.5 ${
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
                <p className="text-2xs text-ink-500 tabular">
                  Amount: {preview.amounts}. Any figures written in the text above are as entered, not converted.
                </p>
              )}
              <div className="flex flex-wrap gap-2 pt-1">
                <Button size="sm" variant="ghost" className="min-h-11 sm:min-h-0" aria-label={`Delete ${r.title}`} iconLeft={<Trash2 className="h-3.5 w-3.5" />} onClick={() => deleteRec(r)}>
                  Delete
                </Button>
              </div>
            </div>
          </details>
          {rejecting === r.id && rejected && (
            <ReasonPicker
              className="mt-3"
              tone="negative"
              prompt="Why was this recommendation rejected? (optional, kept for the record)"
              reasons={REJECT_REASONS}
              confirmLabel="Save the reason"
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
        eyebrow="Proposal"
        title="Recommendations"
        description={
          approvedCurrent
            ? `Version ${approvedCurrent.version} is approved and matches these recommendations. A change here starts a new version for you to approve.`
            : "Include the eligible recommendations in the client proposal in one step, or choose on each row, then approve the version. Approving changes the Before / After straight away. Holding values are confirmed in Accounts & Assets."
        }
        actions={
          // FINAL_UI_UX_POLISH_PLAN.md 8a: one primary action in view. Approve version, or Start a new proposal while the
          // working proposal still holds an approved version's recommendations; the other ways to change the proposal are
          // under More actions.
          <div className="flex flex-wrap items-center gap-2" data-testid="rec-header-actions">
            <MoreActions>
              {/* Task 7: on the Proposal screen, Claude is the Prepare step above. */}
              {!embedded && (
                <MoreActionsItem href="/engagement/proposal" icon={<Bot className="h-4 w-4" aria-hidden />}>
                  Analyze with Stratovell AI
                </MoreActionsItem>
              )}
              <MoreActionsItem onClick={keepCurrent} testId="keep-current">
                Keep current holdings
              </MoreActionsItem>
              <MoreActionsItem onClick={newRec} icon={<Plus className="h-4 w-4" aria-hidden />} testId="new-recommendation">
                New recommendation
              </MoreActionsItem>
            </MoreActions>
            {/* Final polish P1: shows the eligible explanations without approving (the approval dialog offers the same in place). */}
            {nonSampleCount > 0 && <IncludeAllEligible />}
            {/* REPEAT_PROPOSALS.md: offered while the working proposal still holds an approved version's recommendations. */}
            <StartNewProposal onStarted={setNewProposal} variant={newProposalOffer ? "primary" : "secondary"} />
            {nonSampleCount > 0 && <ApproveVersion onApproved={setVersionNotice} onNewProposal={setNewProposal} figuresFor={figuresFor} variant={newProposalOffer ? "secondary" : "primary"} />}
          </div>
        }
      />

      {bulk.unknownPending.length > 0 && (
        <p className="mb-4 text-2xs text-ink-500" data-testid="bulk-approval-unknown-note">
          {bulk.unknownPending.length === 1
            ? "1 listed with origin not recorded isn’t approved with the version: approve it on its row if you mean to use it, or reject it."
            : `${bulk.unknownPending.length} listed with origin not recorded aren’t approved with the version: approve each on its row if you mean to use it, or reject it.`}
        </p>
      )}

      {newProposal && <NewProposalStartedNotice started={newProposal} onDismiss={() => setNewProposal(null)} />}

      {versionNotice && (
        <div role="status" className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md bg-positive-50 ring-1 ring-inset ring-positive-500/40 px-4 py-2.5 text-[13px]" data-testid="approve-version-done">
          <span className="inline-flex items-center gap-1.5 font-semibold text-positive-600">
            <CheckCircle2 className="h-4 w-4" aria-hidden />
            Version {versionNotice.version} approved
            {versionNotice.approved ? `, with ${versionNotice.approved} recommendation${versionNotice.approved === 1 ? "" : "s"} approved in the same step` : ""}.
          </span>
          <span className="text-ink-700">It won&apos;t change when the working proposal does.</span>
          <Link href={sectionHref("deliver")} className="font-medium text-navy-700 hover:underline" data-testid="issue-to-client">
            Issue to client
          </Link>
          <button className="ml-auto text-ink-500 hover:text-ink-800" onClick={() => setVersionNotice(null)}>Dismiss</button>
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
            {view === "draft" && versionOutside > 0 && (
              <span className="block text-warning-600" data-testid="version-outside-draft">
                {versionOutside} approved recommendation{versionOutside === 1 ? " from an approved version isn't" : "s from an approved version aren't"} in this draft, so the next version can&apos;t
                be approved yet: prepare the next proposal to set {versionOutside === 1 ? "it" : "them"} aside, add {versionOutside === 1 ? "it" : "them"} back, or unapprove {versionOutside === 1 ? "it" : "them"}.
              </span>
            )}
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

      <ClaudeWorkNote className="mb-4" />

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
            {mainShown.map(renderMain)}
          </div>
        ) : (
          <p className="rounded-md border border-dashed border-ink-200 px-4 py-3 text-[13px] text-ink-600" data-testid="recs-main-empty">
            No Claude or advisor recommendations {view === "draft" ? "in this draft" : historyShown.length ? "outside earlier versions yet" : "yet"}. Run an analysis in Stratovell AI and add the drafts you choose, or write your own.
          </p>
        ))
      )}

      {historyShown.length > 0 && <VersionHistoryList groups={historyShown} />}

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
              // UI polish PR 4 (8g): the group's other legs with the same reason get the same edit, so it prints once.
              for (const leg of groupReasonEdits(editing!, recs)) upsert({ ...leg, updatedAt: todayIso() });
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

/**
 * 8k: earlier versions' recommendations, set aside from the working proposal. Read-only and collapsed: each version
 * and its PDFs stay exactly as approved, and nothing here approves, includes or changes a record.
 */
function VersionHistoryList({ groups }: { groups: { version: number; approvedAt: string; recommendations: Recommendation[] }[] }) {
  const n = groups.reduce((t, g) => t + g.recommendations.length, 0);
  return (
    <details className="group/history mt-6 rounded-lg border border-ink-100 bg-slatey-50/60" data-testid="version-history">
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 px-4 py-2.5 text-[13px] font-medium text-ink-700 sm:min-h-0 [&::-webkit-details-marker]:hidden">
        <ChevronRight className="h-4 w-4 transition-transform group-open/history:rotate-90" aria-hidden />
        From earlier versions ({n})
        <span className="font-normal text-ink-500">set aside from the working proposal</span>
      </summary>
      <div className="space-y-4 border-t border-ink-100 px-4 py-3">
        <p className="text-[12px] text-ink-500">
          These belong to versions already approved. Each version and its PDFs stay exactly as approved. To use one again, add it to the proposal on the allocation desk.
        </p>
        {groups.map((g) => (
          <section key={g.version} aria-labelledby={`history-v${g.version}`} data-testid={`version-history-${g.version}`}>
            <h3 id={`history-v${g.version}`} className="text-[13px] font-semibold text-ink-700">
              From version {g.version}
              {g.approvedAt ? <span className="font-normal text-ink-500"> (approved {formatTimestampDate(g.approvedAt)})</span> : null}
            </h3>
            <ul className="mt-1.5 divide-y divide-ink-100 rounded-md bg-white ring-1 ring-inset ring-ink-100">
              {g.recommendations.map((r) => (
                <li key={r.id} className="px-3 py-2 text-[13px] text-ink-600" data-testid="version-history-rec">
                  {r.title.trim() || "Untitled recommendation"}
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </details>
  );
}
