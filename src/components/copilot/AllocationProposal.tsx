"use client";

import * as React from "react";
import Link from "next/link";
import { Check, ChevronRight, CircleAlert, CircleCheck, Eye, X } from "lucide-react";
import { useAtlasStore } from "@/store/useStore";
import { normalizeHoldings } from "@/engines/normalizationEngine";
import { evaluateSelection, followsTargets, type FollowsTargetsResult, type MixRow } from "@/engines/allocationProposal";
import { ASSET_CLASS_LABELS } from "@/domain/assetTaxonomy";
import { groupPaper, type GroupPaper } from "@/engines/groupPaper";
import { ADDED, ADDED_EARLIER, PREVIEW_ONLY, copilotSnapshot, previewPhase, reviewHref } from "@/copilot/request";
import { citableFactViews, citationStatus, citedFact, citedSource, subjectName, unnamedFact, type CitationState } from "@/copilot/citations";
import type { AllocationCitations, CitedRef } from "@/domain/types";
import type { CopilotResult } from "@/copilot/agent";
import { referenceWarning } from "@/copilot/shareReferences";
import { decidedUnderTargetsInstruction } from "@/engines/recommendationOrigin";
import type { AllocationRunView } from "@/copilot/tools";
import { Card, CardBody, CardHeader, CardTitle } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { formatCalendarDate, formatCurrency, formatTimestampDate } from "@/utils/formatting";
import { cn } from "@/utils/cn";
import { questionFields } from "@/copilot/questionFields";
import { QuestionCard, type QuestionCardProps } from "@/components/engagement/QuestionCard";

// #119 — Prepare allocation proposal, as the advisor reviews it: the reviewed
// inputs, the decision (a proposed mix, a justified hold or a question), the
// AI's weights labelled as its judgment beside the recorded mix, and the
// implementation groups. What a selection produces is recalculated here with
// the shared engine (evaluateSelection) on the live workspace. Nothing is added
// until the advisor adds it; adding never approves anything.

const OUTCOME_LABEL = { propose: "Proposed mix", maintain: "Justified hold", ask: "Question first" } as const;
const pts = (n: number | null) => (n == null ? "—" : `${n > 0 ? "+" : ""}${n.toFixed(1)} pp`);
const pct = (n: number | null) => (n == null ? "—" : `${n.toFixed(1)}%`);

export function AllocationProposal(props: {
  result: CopilotResult & { allocation: AllocationRunView };
  stale: boolean;
  existing: Set<string>;
  addedHere: Set<string>;
  onAdd: (ids: string[]) => void;
  onDiscard: () => void;
  note: { tone: "info" | "error"; text: string } | null;
  /** Task 6: how a question's answer is shared back (the card shares it itself) or run again; the card reads the workspace. */
  answers?: Pick<QuestionCardProps, "share" | "onPrepareAgain">;
}) {
  const { result, stale, existing, addedHere } = props;
  const a = result.allocation;
  const s = useAtlasStore();
  const ccy = a.reportingCurrency;
  // Whole units, as the recommendation titles in the list and the Approve version dialog show them.
  const money = (n: number | null) => (n == null ? "—" : formatCurrency(n, ccy, { minimumFractionDigits: 0 }));
  const legsOf = (ids: Set<string>) => result.drafts.filter((d) => a.groups.some((g) => ids.has(g.id) && g.legIds.includes(d.id)));
  const strategy = result.drafts.find((d) => d.id === a.strategyDraftId) ?? null;
  const judgment =
    result.mode === "live" && result.provider?.name === "anthropic"
      ? "Claude's judgment"
      : result.provider?.name === "connector"
        ? "the judgment returned via connector (model unverified)"
        : result.provider?.name === "test_client"
          ? "the connector test client's scripted example (not a model)"
          : "the test provider's scripted example (not a model)";

  // The engine on the live workspace: the recorded mix, the proposal, and what the selected groups produce.
  const inputs = React.useMemo(
    () => ({ holdings: normalizeHoldings(s.holdings, s.fxRates, ccy), accounts: s.accounts, recommendations: s.recommendations, draft: s.workingDraft, fx: { reportingCurrency: ccy, rates: s.fxRates }, client: s.client }),
    [s.holdings, s.fxRates, s.accounts, s.recommendations, s.workingDraft, s.client, ccy]
  );
  // PR 7: each group's working paper, from the shared engines on the live workspace.
  const papers = React.useMemo(
    () => new Map(a.groups.map((g) => [g.id, groupPaper(inputs, legsOf(new Set([g.id])), { classifications: s.classifications })] as const)),
    [inputs, s.classifications, a.groups, result.drafts] // eslint-disable-line react-hooks/exhaustive-deps
  );
  // A group with a purchase the client's restrictions block can't be selected; one that can't be checked can.
  const selectable = (g: AllocationRunView["groups"][number]) => g.problem == null && papers.get(g.id)?.restriction !== "blocked";
  const [chosen, setChosen] = React.useState<Set<string>>(() => new Set(a.groups.filter(selectable).map((g) => g.id)));
  const unselected = React.useMemo(() => evaluateSelection(inputs, [], a.proposedWeights), [inputs, a.proposedWeights]);
  const selection = React.useMemo(() => evaluateSelection(inputs, legsOf(chosen), a.proposedWeights), [inputs, chosen, a.proposedWeights]); // eslint-disable-line react-hooks/exhaustive-deps

  // PR 5c (R20): the facts Claude cited, recomputed from the live workspace, so a changed fact says so in words.
  const cited = React.useMemo(() => {
    if (!a.citations) return null;
    // #162: through the engagement's sharing mode (a connector decision was made under it), then private.
    const facts = citableFactViews(copilotSnapshot(s), s.shareSettings, new Date());
    return { facts, status: citationStatus(a.citations, facts) };
  }, [a.citations, s]);
  // A cited fact by its recorded name. A holding or account that changed isn't named: its place may now hold another.
  const plain = (c: CitedRef): string => {
    const facts = cited?.facts ?? [];
    const found = citedFact(c, facts);
    if (found) return subjectName(found.fact, s) ?? found.fact.label;
    const f = facts[0]?.get(c.ref);
    return unnamedFact(c.ref) ?? (f ? f.label : "a fact no longer in this workspace");
  };

  // "Show evidence": where each cited fact comes from and when, in words.
  const sourceOf = (c: CitedRef): string | null => {
    const found = cited ? citedFact(c, cited.facts) : null;
    if (!found) return null;
    const subject = found.fact.subject;
    if (subject?.kind === "holding") {
      const h = s.holdings.find((x) => x.id === subject.id);
      if (!h) return null;
      const date = h.valuationDate ?? h.valuationSource.asOf;
      return `value ${VALUE_SOURCE[h.valuationSource.kind]}${date ? `, as of ${formatCalendarDate(date)}` : ""}`;
    }
    if (subject?.kind === "account") {
      const acc = s.accounts.find((x) => x.id === subject.id);
      if (!acc) return null;
      return acc.taxTreatment ? `tax treatment you reviewed on ${formatTimestampDate(acc.taxTreatment.reviewedAt)}` : "tax treatment not recorded";
    }
    return citedSource(found.ref, s.client.discovery?.answers);
  };

  const toAdd = [...(strategy ? [strategy.id] : []), ...legsOf(chosen).map((d) => d.id)];
  const { phase, added } = previewPhase(result.drafts.filter((d) => toAdd.includes(d.id) || existing.has(d.id)), existing, stale, addedHere);
  const targets = Object.keys(s.workingDraft.targets).length > 0;
  // Final review F1: only a decision made under the instruction to follow the targets is measured against them, by the
  // prompt version recorded when it was made. An earlier one (or one with no version) keeps the neutral wording main showed.
  const measured = decidedUnderTargetsInstruction(result.provider?.promptVersion);
  const canAdd = phase === "preview" && toAdd.length > 0 && selection.problems.length === 0;
  // Final usability task 3: the decision measured against the advisor's recorded targets (Task 2's engine, read now from
  // the stored decision; nothing is stored). Fix round 1: on the groups selected, which are what "Add to proposal" adds.
  const targetCheck = React.useMemo(
    // Codex round 1: with the approval guard's restriction check read now, so a purchase restricted since cannot pass.
    () => (a.outcome === "ask" || !measured ? null : followsTargets(inputs, a, legsOf(chosen), { classifications: s.classifications })),
    [inputs, a, result.drafts, chosen, s.classifications, measured] // eslint-disable-line react-hooks/exhaustive-deps
  );
  const adds =
    a.outcome === "maintain"
      ? "Adds the hold as a no-trade recommendation"
      : legsOf(chosen).length
      ? `Adds the strategy and ${chosen.size} selected group${chosen.size === 1 ? "" : "s"}`
      : "Adds the strategy only (no trades)";

  return (
    <Card className={cn("border-l-4", phase === "added" ? "border-l-positive-500" : "border-l-gold-400")} data-testid="allocation-proposal" data-outcome={a.outcome}>
      <CardHeader className="flex flex-wrap items-center gap-2">
        <CardTitle>Allocation proposal</CardTitle>
        <Badge tone={a.outcome === "ask" ? "warning" : "navy"} data-testid="allocation-outcome">
          {OUTCOME_LABEL[a.outcome]}
        </Badge>
        {a.exploratory && (
          <Badge tone="warning" data-testid="allocation-exploratory-badge">
            Exploratory
          </Badge>
        )}
      </CardHeader>
      <CardBody className="space-y-4">
        {/* PR 6b: exploratory: shown and addable for review, never approved as a complete proposal. */}
        {a.exploratory && (
          <div role="note" className="rounded-md bg-warning-50 px-3 py-2 text-[13px] text-ink-800 ring-1 ring-inset ring-warning-500/40" data-testid="allocation-exploratory">
            <p>
              <span className="font-medium">Exploratory, not approvable.</span> You can add it to review the thinking, but it can&apos;t be approved as part of a complete proposal. Prepare a new allocation proposal once the facts are complete.
            </p>
            <ul className="mt-1 list-disc pl-5 text-ink-700">
              {a.exploratory.claude && <li>Claude marked it incomplete: {a.exploratory.claude}</li>}
              {a.exploratory.stratovell.map((reason) => (
                <li key={reason}>Stratovell couldn&apos;t evaluate {reason}</li>
              ))}
            </ul>
          </div>
        )}
        <FigureFlags figures={result.figures} />
        {/* A question answered on its card names its rows there, so a share label it uses isn't an action to edit. */}
        {result.unresolvedReferences && result.unresolvedReferences.length > 0 && !(a.outcome === "ask" && a.question?.about && questionFields(a.question).length > 0) && (
          <div role="alert" className="rounded-md bg-warning-50 ring-1 ring-inset ring-warning-500/40 px-3 py-2 text-[13px] text-ink-800" data-testid="allocation-unresolved-refs">
            <span className="font-medium">{referenceWarning(result.unresolvedReferences).lead}</span> {referenceWarning(result.unresolvedReferences).detail}
          </div>
        )}

        {a.outcome === "ask" ? (
          <>
            <p className="text-[13px] text-ink-600" data-testid="allocation-inputs">
              <span className="font-medium text-ink-800">Reviewed inputs:</span> {money(a.scopeTotal)} in &ldquo;{result.context.alternativeName}&rdquo;&apos;s scope · client brief{" "}
              {a.briefReady ? "material answers reviewed" : "not ready"}
              {a.scopeAccounts.length > 0 && <> · accounts: {a.scopeAccounts.join(", ")}</>}.
            </p>
            <div className="space-y-2" data-testid="allocation-question">
              {/* Task 6: the card carries the question, what it decides, the answer fields and the share; nothing above it repeats them. */}
              {a.question && <QuestionCard question={a.question} scopeAccountIds={result.context.scopeAccountIds} share={props.answers?.share ?? null} onPrepareAgain={props.answers?.onPrepareAgain} />}
              {a.briefIssues.length > 0 && (
                <details className="text-[13px] text-ink-700" data-testid="allocation-question-issues">
                  <summary className="cursor-pointer">What else the brief is missing ({a.briefIssues.length})</summary>
                  <ul className="mt-1 list-disc pl-5">
                    {a.briefIssues.map((x) => (
                      <li key={x}>{x}</li>
                    ))}
                  </ul>
                </details>
              )}
            </div>
          </>
        ) : (
          <>
            {/* Final usability task 3: the plain summary first. Every figure is the engines'. */}
            <div data-testid="allocation-summary">
              <h3 className="font-serif text-xl text-ink-900" data-testid="allocation-headline">
                {a.headline}
              </h3>
              {targetCheck && <TargetsSummary check={targetCheck} hold={a.outcome === "maintain"} />}
              {!measured && (
                <p className="mt-2 text-[13px] text-ink-700" data-testid="allocation-weights-judgment">
                  Proposed weights: {judgment}; {targets ? "your desk targets are separate and unchanged" : "no advisor-set target"}.
                </p>
              )}
              {a.outcome === "propose" && a.groups.length > 0 && (
                <ul className="mt-3 space-y-1.5 text-[14px] text-ink-800" data-testid="allocation-group-lines">
                  {a.groups.map((g) => (
                    <li key={g.id} className={cn("tabular", g.problem && "text-negative-600", !g.problem && !chosen.has(g.id) && "text-ink-500")}>
                      {groupLine(g, money)}
                      {!g.problem && !chosen.has(g.id) && " (not selected, so not added)"}
                    </li>
                  ))}
                </ul>
              )}
              {a.outcome === "propose" && a.groups.length === 0 && <p className="mt-2 text-[13px] text-ink-700">No funded group was proposed from the holdings already owned.</p>}
              {a.outcome === "maintain" && (
                <p className="mt-2 text-[13px] text-ink-700" data-testid="allocation-hold-note">
                  This hold adds no action: it keeps the recorded mix.
                  {selection.existingActions > 0 &&
                    ` ${selection.existingActions} action${selection.existingActions === 1 ? "" : "s"} already in this alternative (not part of this hold) would change the mix to ${selection.rows.map((r) => `${r.label} ${pct(r.resultPct)}`).join(", ")}.`}
                </p>
              )}
            </div>

            <details className="group/working rounded-md ring-1 ring-inset ring-ink-100" data-testid="show-working">
              <summary className="flex min-h-11 cursor-pointer list-none items-center gap-1.5 px-3 text-[13px] font-medium text-navy-700 hover:text-navy-800 [&::-webkit-details-marker]:hidden">
                <ChevronRight className="h-4 w-4 transition-transform group-open/working:rotate-90" aria-hidden />
                Show working
                <span className="ml-1 hidden font-normal text-ink-500 sm:inline">Claude&apos;s reasons, the evidence and each group&apos;s working paper</span>
              </summary>
              <div className="space-y-4 border-t border-ink-100 px-3 pb-3 pt-3">
                <p className="text-[13px] text-ink-600" data-testid="allocation-inputs">
                  <span className="font-medium text-ink-800">Reviewed inputs:</span> {money(a.scopeTotal)} in &ldquo;{result.context.alternativeName}&rdquo;&apos;s scope · client brief{" "}
                  {a.briefReady ? "material answers reviewed" : "not ready"} · {!targets ? "no advisor-set target" : measured ? "your desk targets are compared above and never changed" : "your desk targets are separate and unchanged"}
                  {a.scopeAccounts.length > 0 && <> · accounts: {a.scopeAccounts.join(", ")}</>}.
                </p>
                {a.unknowns.length > 0 && (
                  <p className="text-[13px] text-ink-700" data-testid="allocation-unknowns">
                    <span className="font-medium text-ink-800">Still unknown:</span> {a.unknowns.join(" ")} Nothing is assumed for these; tax and cost-basis effects aren&apos;t estimated.
                  </p>
                )}
                <div>
                  <p className="text-sm text-ink-700 leading-relaxed">{a.rationale}</p>
                  {a.clientBasis.length > 0 && (
                    <ul className="mt-2 space-y-1 text-[13px] text-ink-700" data-testid="allocation-client-basis">
                      {a.clientBasis.map((b) => (
                        <li key={b.question}>
                          <span className="font-medium text-ink-800">
                            {b.label}: &ldquo;{b.said}&rdquo;
                          </span>{" "}
                          — {b.supports}
                        </li>
                      ))}
                    </ul>
                  )}
                  <p className="text-2xs text-ink-500 mt-1">The quoted answers are the client&apos;s, as you recorded and reviewed them; how they support the decision is {judgment}.</p>
                  {cited && <ChangedBasis citations={a.citations!} status={cited.status} plain={plain} />}
                </div>
                <MixTable rows={unselected.rows} money={money} judgment={judgment} hold={a.outcome === "maintain"} />
                {a.alternative && (
                  <p className="text-[13px] text-ink-700" data-testid="allocation-alternative">
                    <span className="font-medium text-ink-800">Alternative considered: </span>
                    {a.alternative.summary}
                    {a.alternative.weights && ` (${a.alternative.weights.map((w) => `${pct(w.pct)} ${unselected.rows.find((r) => r.assetClass === w.assetClass)?.label ?? w.assetClass}`).join(" / ")})`}
                  </p>
                )}
                {a.citations && a.citations.uncertainties.length > 0 && (
                  <div className="text-[13px] text-ink-700" data-testid="allocation-uncertainties">
                    <span className="font-medium text-ink-800">What this decision is unsure of</span> ({judgment}):
                    <ul className="list-disc pl-5 mt-0.5">
                      {a.citations.uncertainties.map((u) => (
                        <li key={u}>{u}</li>
                      ))}
                    </ul>
                  </div>
                )}
                {a.unclassified.length > 0 && (
                  <p role="note" className="text-[13px] text-warning-600">
                    Unclassified holdings in scope (shown as their own class, never spread across the others): {a.unclassified.map((u) => u.name).join(", ")}.
                  </p>
                )}
                {a.outcome === "propose" && (
                  <div className="space-y-2">
                    <h4 className="text-[13px] font-semibold text-ink-700">How it would be implemented</h4>
                    {a.groups.length === 0 && <p className="text-[13px] text-ink-700">No funded group was proposed from the holdings already owned; the mix below is what is achievable now.</p>}
                    {a.groups.map((g, i) => {
                      const paper = papers.get(g.id)!;
                      const cites = a.citations?.groups.find((x) => x.groupId === g.id) ?? null;
                      const blocked = !!g.problem || paper.restriction === "blocked";
                      return (
                        <div key={g.id} className={cn("block rounded-md border p-3", blocked ? "border-negative-500/30 bg-negative-50" : "border-ink-100")} data-testid="allocation-group" data-restriction={paper.restriction ?? "none"}>
                          <div className="flex items-start gap-2">
                            <input
                              type="checkbox"
                              className="mt-1 h-4 w-4 accent-navy-700"
                              disabled={!selectable(g) || phase !== "preview"}
                              checked={chosen.has(g.id)}
                              onChange={() =>
                                setChosen((c) => {
                                  const n = new Set(c);
                                  if (n.has(g.id)) n.delete(g.id);
                                  else n.add(g.id);
                                  return n;
                                })
                              }
                              aria-label={`Select "${g.title}"`}
                            />
                            <div className="min-w-0 flex-1">
                              <div className="font-medium text-ink-900">
                                {i + 1}. {g.title}
                              </div>
                              <p className="text-[13px] text-ink-700">{g.rationale}</p>
                              <ul className="text-[13px] text-ink-700 mt-1">
                                {g.legs.map((l, li) => (
                                  <li key={`${l.holdingId ?? "candidate"}-${l.change}-${li}`}>
                                    {l.candidate ? "Buy" : l.change === "reduce" ? "Reduce" : "Buy more of"} {l.name} {l.candidate ? "for" : "by"} <span className="tabular">{money(l.amount)}</span> ({l.accountName})
                                    {l.candidate && <span className="text-warning-600"> · new candidate, exploratory until you review it</span>}
                                  </li>
                                ))}
                              </ul>
                              {g.legs.length > 1 && <p className="text-2xs text-ink-500">The sale and the purchase form one funded group: applied together or not at all.</p>}
                              <WorkingPaper paper={paper} money={money} tradeOff={cites?.tradeOffs ?? null} open={cites && cited && cites.unresolved.length > 0 ? <FactList cites={cites.unresolved} status={cited.status} plain={plain} /> : null} judgment={judgment} />
                              {cited && cites && (
                                <details className="mt-2 text-[13px]" data-testid="group-evidence">
                                  <summary className="cursor-pointer select-none font-medium text-navy-700">Show evidence</summary>
                                  <GroupCitations cites={cites} status={cited.status} plain={plain} judgment={judgment} sourceOf={sourceOf} />
                                </details>
                              )}
                              {g.problem && (
                                <p role="alert" className="text-[13px] text-negative-600 mt-1" data-testid="allocation-group-problem">
                                  Not available: {g.problem}
                                </p>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                    <SelectionTable rows={selection.rows} money={money} existingActions={selection.existingActions} />
                  </div>
                )}
              </div>
            </details>
            {selection.problems.length > 0 && (
              <p role="alert" className="text-[13px] text-negative-600" data-testid="allocation-selection-problems">
                These groups can&apos;t be applied together: {selection.problems.join(" ")}
              </p>
            )}

            <div role="status" data-testid="allocation-phase" data-phase={a.addable ? phase : "not_addable"} className="text-[13px]">
              {!a.addable ? (
                <span role="alert" className="flex items-start gap-2 text-ink-800">
                  <CircleAlert className="h-4 w-4 mt-0.5 shrink-0 text-warning-600" />
                  <span>
                    <strong>{PREVIEW_ONLY}</strong> The run didn&apos;t complete ({result.status.replace(/_/g, " ")}), so nothing from it can be added. Prepare the proposal again.
                  </span>
                </span>
              ) : phase === "added" ? (
                <span className="flex items-center gap-2 font-semibold text-positive-600">
                  <CircleCheck className="h-4 w-4" />
                  {added.some((id) => addedHere.has(id)) ? ADDED : ADDED_EARLIER}{" "}
                  <Link href={reviewHref(added)} className="font-medium text-navy-700 underline">
                    Review and approve
                  </Link>
                </span>
              ) : phase === "stale" ? (
                <span role="alert" className="flex items-start gap-2 text-ink-800">
                  <CircleAlert className="h-4 w-4 mt-0.5 shrink-0 text-warning-600" />
                  <span>
                    <strong>{PREVIEW_ONLY}</strong> The brief, scope or holdings changed after this proposal, so it can&apos;t be added. Prepare it again.
                  </span>
                </span>
              ) : (
                <span className="flex items-start gap-2 text-warning-600">
                  <Eye className="h-4 w-4 mt-0.5 shrink-0" />
                  <span>
                    <strong>{PREVIEW_ONLY}</strong> <span className="text-ink-700">A preview is not an order. Nothing is approved by adding it.</span>
                  </span>
                </span>
              )}
            </div>
            {a.addable && phase === "preview" && (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                <Button onClick={() => props.onAdd(toAdd)} disabled={!canAdd} iconLeft={<Check className="h-4 w-4" />} className="min-h-11 sm:min-h-0" data-testid="allocation-add">
                  Add to proposal
                </Button>
                <Button variant="ghost" onClick={props.onDiscard} iconLeft={<X className="h-4 w-4" />} className="min-h-11 sm:min-h-0">
                  Discard
                </Button>
                <p className="basis-full text-[12px] text-ink-600" data-testid="allocation-add-what">
                  {adds} to &ldquo;{result.context.alternativeName}&rdquo;, unapproved. Approve it on the Recommendations page.
                </p>
              </div>
            )}
          </>
        )}
        {props.note && (
          <p role={props.note.tone === "error" ? "alert" : "status"} className={cn("text-[13px]", props.note.tone === "error" ? "text-negative-600" : "text-ink-700")} data-testid="allocation-note">
            {props.note.text}
          </p>
        )}
      </CardBody>
    </Card>
  );
}

/** One group in plain words: "Account: sell $X of A and $Y of B; buy $Z of C", or why the engines refused it. */
function groupLine(g: AllocationRunView["groups"][number], money: (n: number | null) => string): string {
  if (g.problem) return `${g.title}: not available. ${g.problem}`;
  const account = [...new Set(g.legs.map((l) => l.accountName))].join(" and ");
  const list = (xs: string[]) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
  const sells = g.legs.filter((l) => l.change === "reduce").map((l) => `${money(l.amount)} of ${l.name}`);
  const buys = g.legs.filter((l) => l.change === "increase").map((l) => `${money(l.amount)} of ${l.name}${l.candidate ? " (a new candidate you still review)" : ""}`);
  const parts = [sells.length ? `sell ${list(sells)}` : "", buys.length ? `buy ${list(buys)}` : ""].filter(Boolean);
  return `${account}: ${parts.join("; ")}`;
}

const fmtTarget = (n: number) => (Number.isInteger(n) ? `${n}` : n.toFixed(1));

/**
 * Final usability task 3: the advisor's targets beside the engines' calculated mix for the decision (followsTargets).
 * "Follows your targets" only when the engine says aligned; otherwise each class's target and result with the reasons.
 */
function TargetsSummary({ check, hold }: { check: FollowsTargetsResult; hold: boolean }) {
  if (check.status === "no_valid_targets") {
    const none = /^No target mix is recorded/.test(check.reason);
    return (
      <p className="mt-2 text-[13px] text-ink-700" data-testid="allocation-targets" data-state="no_valid_targets">
        {none ? "You haven't recorded targets for this alternative, so the weights are Claude's judgment." : `Your targets aren't a valid target mix: ${check.reason} The weights are Claude's judgment.`}
      </p>
    );
  }
  const label = (c: string) => ASSET_CLASS_LABELS[c as keyof typeof ASSET_CLASS_LABELS] ?? c;
  const classes = check.perClass.map((c) => label(c.assetClass)).join(" / ");
  const mix = `${check.perClass.map((c) => fmtTarget(c.targetPct)).join(" / ")} → ${check.perClass.map((c) => c.proposedPct.toFixed(1)).join(" / ")}`;
  if (check.aligned)
    return (
      <div className="mt-2 rounded-md bg-positive-50 px-3 py-2 ring-1 ring-inset ring-positive-500/30" data-testid="allocation-targets" data-state="aligned">
        <p className="flex items-center gap-1.5 text-[14px] font-semibold text-positive-600">
          <CircleCheck className="h-4 w-4" aria-hidden />
          Follows your targets
        </p>
        <p className="mt-0.5 text-[14px] text-ink-800 tabular">
          {classes}: {mix}
        </p>
        <p className="text-[12px] text-ink-600">Your target → the engines&apos; calculated mix{hold ? " (no trades)" : " after the selected trades"}, each class within {check.tolerancePts} point{check.tolerancePts === 1 ? "" : "s"}.</p>
      </div>
    );
  const heading = check.exploratory ? "Exploratory: not yet a complete proposal" : check.allClassesWithinTolerance ? `Within ${check.tolerancePts} point${check.tolerancePts === 1 ? "" : "s"} of your targets, but not ready` : "Doesn't reach your targets";
  const reasons = [
    ...(check.exploratory ? [check.exploratory] : []),
    ...check.pendingCandidates.map((n) => `${n} is a new candidate you still need to review.`),
    ...check.refusedGroups.map((g) => `Group ${g.index}, "${g.title}", couldn't be used: ${g.problem}`),
    ...check.restrictedPurchases,
    ...check.combinedProblems,
    ...check.deviations.flatMap((d) => d.reasons.map((r) => `${label(d.assetClass)}: ${r}`)),
    ...(check.unexplainedDeparture ? ["Claude's weights differ from your targets and it gave no client basis to explain why."] : []),
  ];
  return (
    <div className="mt-2 rounded-md bg-warning-50 px-3 py-2 ring-1 ring-inset ring-warning-500/40" data-testid="allocation-targets" data-state="not_aligned">
      <p className="flex items-center gap-1.5 text-[14px] font-semibold text-warning-700">
        <CircleAlert className="h-4 w-4" aria-hidden />
        {heading}
      </p>
      <ul className="mt-1 space-y-0.5 text-[13px] text-ink-800 tabular">
        {check.perClass.map((c) => (
          <li key={c.assetClass}>
            {label(c.assetClass)}: target {c.targetPct.toFixed(1)}%, calculated {c.proposedPct.toFixed(1)}%
            {!c.withinTolerance && <span className="text-warning-700"> ({c.diffPts > 0 ? "+" : "\u2212"}{Math.abs(c.diffPts).toFixed(1)} points)</span>}
          </li>
        ))}
      </ul>
      {reasons.length > 0 && (
        <ul className="mt-1.5 list-disc space-y-0.5 pl-5 text-[13px] text-ink-700" data-testid="allocation-targets-reasons">
          {reasons.map((r) => (
            <li key={r}>{r}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

const CHANGED = (st: Exclude<CitationState, "current">, ref: string) =>
  unnamedFact(ref) ? "Changed or removed since Claude saw it" : st === "changed" ? "Changed since Claude saw it" : "No longer in the workspace";

type SourceOf = (c: CitedRef) => string | null;

function Fact({ cite, status, plain, sourceOf }: { cite: CitedRef; status: Map<string, CitationState>; plain: (c: CitedRef) => string; sourceOf?: SourceOf }) {
  const st = status.get(cite.ref) ?? "current";
  const source = st === "current" ? sourceOf?.(cite) : null;
  return (
    <span data-testid="cited-fact" data-state={st}>
      {plain(cite)}
      {source && <span className="text-ink-500"> ({source})</span>}
      {st !== "current" && (
        <span className="ml-1 rounded bg-warning-50 px-1 text-2xs font-medium text-warning-700" data-testid="cited-fact-changed">
          {CHANGED(st, cite.ref)}
        </span>
      )}
    </span>
  );
}

function FactList({ cites, status, plain, sourceOf }: { cites: CitedRef[]; status: Map<string, CitationState>; plain: (c: CitedRef) => string; sourceOf?: SourceOf }) {
  return (
    <>
      {cites.map((c, i) => (
        <React.Fragment key={c.ref}>
          {i > 0 && ", "}
          <Fact cite={c} status={status} plain={plain} sourceOf={sourceOf} />
        </React.Fragment>
      ))}
    </>
  );
}

/** A changed fact behind the client basis is named once, above the groups. */
function ChangedBasis({ citations, status, plain }: { citations: AllocationCitations; status: Map<string, CitationState>; plain: (c: CitedRef) => string }) {
  const moved = citations.basis.filter((b) => (status.get(b.ref) ?? "current") !== "current");
  if (moved.length === 0) return null;
  return (
    <p role="note" className="text-[13px] text-warning-700 mt-1" data-testid="allocation-basis-changed">
      Since Claude read them: <FactList cites={moved} status={status} plain={plain} />. Review the decision against today&apos;s answers before relying on it.
    </p>
  );
}

/**
 * Per group, behind "Show evidence": the recorded facts it rests on with their source and date, apart from Claude's
 * own assumptions and judgement. The trade-off and what is still open are on the working paper itself.
 */
function GroupCitations({ cites, status, plain, judgment, sourceOf }: { cites: AllocationCitations["groups"][number]; status: Map<string, CitationState>; plain: (c: CitedRef) => string; judgment: string; sourceOf: SourceOf }) {
  const reasoning = [...cites.assumptions.map((x) => ({ k: "Assumes", x })), ...(cites.judgement ? [{ k: "Judgment", x: cites.judgement }] : [])];
  return (
    <dl className="mt-2 grid gap-1 border-t border-ink-100 pt-2 text-[13px] sm:grid-cols-[8rem_1fr]" data-testid="allocation-group-citations">
      {cites.evidence.length > 0 && (
        <>
          <dt className="font-medium text-ink-800">Rests on</dt>
          <dd className="text-ink-700" data-testid="group-rests-on">
            <FactList cites={cites.evidence} status={status} plain={plain} sourceOf={sourceOf} />
          </dd>
        </>
      )}
      {cites.objective && (
        <>
          <dt className="font-medium text-ink-800">Serves</dt>
          <dd className="text-ink-700" data-testid="group-serves">
            <Fact cite={cites.objective} status={status} plain={plain} sourceOf={sourceOf} />
          </dd>
        </>
      )}
      {reasoning.length > 0 && (
        <>
          <dt className="font-medium text-ink-800">Reasoning</dt>
          <dd className="text-ink-700" data-testid="group-reasoning">
            <span className="text-2xs text-ink-500">{judgment[0].toUpperCase() + judgment.slice(1)}, not a recorded fact:</span>
            <ul className="mt-0.5 space-y-0.5">
              {reasoning.map((r, i) => (
                <li key={i}>
                  <span className="text-ink-500">{r.k}:</span> {r.x}
                </li>
              ))}
            </ul>
          </dd>
        </>
      )}
    </dl>
  );
}

const VALUE_SOURCE: Record<string, string> = {
  statement: "from a statement",
  advisor_entered: "entered by you",
  advisor_override: "overridden by you",
  market_data: "from market data",
  manual_valuation: "from a manual valuation",
  mock: "from sample data",
};
const signedPts = (n: number) => `${n > 0 ? "+" : n < 0 ? "\u2212" : ""}${Math.abs(n).toFixed(1)} pp`;
const DIMENSION_LABEL = { industry: "Industry", geography: "Geography", currency: "Currency" } as const;

/**
 * PR 7: one group as the advisor's working paper, in words: its own before and after, the exposure and largest
 * holding it moves, the cash it uses, the tax facts a sale turns on, the trade-off, what's still open and the
 * restriction check. Every figure is the shared engines'; nothing is estimated.
 */
function WorkingPaper({ paper, money, tradeOff, open, judgment }: { paper: GroupPaper; money: (n: number | null) => string; tradeOff: string | null; open: React.ReactNode; judgment: string }) {
  const moved = paper.mix.filter((r) => Math.abs(r.deltaPts) >= 0.05);
  const exposure = paper.exposure.filter((d) => d.moved.length > 0);
  const tax = paper.legs.flatMap((l) => l.tax.map((t) => t.text));
  const sells = paper.legs.some((l) => l.change === "reduce");
  const restrictions = paper.legs.filter((l) => l.restriction);
  const pctOr = (n: number | null) => (n == null ? "none" : pct(n));
  const Row = ({ k, testid, tone, children }: { k: string; testid: string; tone?: "warn" | "bad"; children: React.ReactNode }) => (
    <>
      <dt className={cn("font-medium", tone === "bad" ? "text-negative-700" : tone === "warn" ? "text-warning-700" : "text-ink-800")}>{k}</dt>
      <dd className="min-w-0 text-ink-700" data-testid={testid}>
        {children}
      </dd>
    </>
  );
  return (
    <dl className="mt-2 grid gap-x-3 gap-y-1 border-t border-ink-100 pt-2 text-[13px] sm:grid-cols-[8rem_1fr]" data-testid="group-paper">
      {restrictions.length > 0 && (
        <Row k={paper.restriction === "blocked" ? "Restricted" : "Restriction check"} testid="group-restriction" tone={paper.restriction === "blocked" ? "bad" : "warn"}>
          <ul className="space-y-0.5">
            {restrictions.map((l) => (
              <li key={l.id}>{l.restriction!.text}</li>
            ))}
          </ul>
        </Row>
      )}
      <Row k="This group alone" testid="group-before-after">
        {moved.length === 0 ? (
          "No asset class moves."
        ) : (
          <ul className="tabular">
            {moved.map((r) => (
              <li key={r.assetClass}>
                {r.label} {pct(r.beforePct)} → {pct(r.afterPct)} <span className={cn(r.deltaPts > 0 ? "text-positive-700" : "text-ink-600")}>{signedPts(r.deltaPts)}</span>
              </li>
            ))}
          </ul>
        )}
      </Row>
      {exposure.map((d) => (
        <Row key={d.dimension} k={DIMENSION_LABEL[d.dimension]} testid={`group-exposure-${d.dimension}`}>
          <span className="tabular">
            {d.moved.map((b, i) => (
              <React.Fragment key={b.id}>
                {i > 0 && "; "}
                <span className={cn(b.kind === "not_available" && "text-warning-700")}>{b.label}</span> {pctOr(b.beforePct)} → {pctOr(b.afterPct)}
              </React.Fragment>
            ))}
          </span>
          {d.coverage.after != null && d.coverage.after < 99.95 && (
            <span className="block text-2xs text-ink-500">
              {d.coverage.after < 0.05 ? "No source states this for these holdings yet: shown as not available, never as zero." : `Known for ${pct(d.coverage.after)} of the value it applies to; the rest is not available, never counted as zero.`}
            </span>
          )}
        </Row>
      ))}
      {(paper.largest.before || paper.largest.after) && (
        <Row k="Largest holding" testid="group-largest">
          <span className="tabular">
            {paper.largest.before?.name === paper.largest.after?.name ? (
              <>
                {paper.largest.after?.name} {pctOr(paper.largest.before?.pct ?? null)} → {pctOr(paper.largest.after?.pct ?? null)}
              </>
            ) : (
              <>
                {paper.largest.before ? `${paper.largest.before.name} ${pctOr(paper.largest.before.pct)}` : "none"} → {paper.largest.after ? `${paper.largest.after.name} ${pctOr(paper.largest.after.pct)}` : "none"}
              </>
            )}
          </span>
          <span className="block text-2xs text-ink-500">Held directly; holdings inside funds are shown on Portfolio › Exposure.</span>
        </Row>
      )}
      {(paper.cash.length > 0 || paper.problems.length > 0) && (
        <Row k="Cash" testid="group-cash" tone={paper.problems.length ? "bad" : undefined}>
          <ul className="tabular">
            {paper.cash.map((c) => (
              <li key={c.holdingId}>
                {c.name} ({c.accountName}) {money(c.before)} → {money(c.after)} ({c.change > 0 ? "+" : "\u2212"}
                {money(Math.abs(c.change))})
              </li>
            ))}
            {paper.problems.map((p) => (
              <li key={p} className="text-negative-600">
                {p}
              </li>
            ))}
          </ul>
        </Row>
      )}
      {sells && (
        <Row k="Tax" testid="group-tax" tone={tax.length ? "warn" : undefined}>
          {tax.length ? tax.join(" ") : "Tax treatment and cost basis are recorded."} No realised gain is estimated.
        </Row>
      )}
      {tradeOff && (
        <Row k="Trade-off" testid="group-trade-off">
          {tradeOff} <span className="text-2xs text-ink-500">({judgment})</span>
        </Row>
      )}
      {open && (
        <Row k="Still open" testid="group-open" tone="warn">
          {open}
        </Row>
      )}
    </dl>
  );
}

function MixTable({ rows, money, judgment, hold }: { rows: MixRow[]; money: (n: number | null) => string; judgment: string; hold: boolean }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-[13px]" data-testid="allocation-mix">
        <thead className="text-left text-ink-500">
          <tr>
            <th className="py-1 pr-3 font-medium">Asset class</th>
            <th className="py-1 pr-3 font-medium">Current</th>
            <th className="py-1 pr-3 font-medium">{hold ? "Kept" : "Proposed"}</th>
            <th className="py-1 pr-3 font-medium">Change</th>
            <th className="py-1 font-medium">Net amount</th>
          </tr>
        </thead>
        <tbody className="tabular">
          {rows.map((r) => (
            <tr key={r.assetClass} className="border-t border-ink-100">
              <td className="py-1 pr-3">{r.label}</td>
              <td className="py-1 pr-3">{pct(r.currentPct)}</td>
              <td className="py-1 pr-3 font-medium text-navy-700">{pct(r.proposedPct)}</td>
              <td className="py-1 pr-3">{pts(r.changePts)}</td>
              <td className="py-1">{r.changeAmount == null ? "—" : `${r.changeAmount > 0 ? "+" : ""}${money(r.changeAmount)}`}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="text-2xs text-ink-500 mt-1">
        Proposed weights: {judgment}, not your desk targets and not a calculated result. Current figures come from Stratovell&apos;s engines; pp = percentage points of the same in-scope portfolio.
      </p>
    </div>
  );
}

function SelectionTable({ rows, money, existingActions }: { rows: MixRow[]; money: (n: number | null) => string; existingActions: number }) {
  return (
    <div className="overflow-x-auto">
      <h4 className="text-[13px] font-semibold uppercase tracking-wide text-ink-500 mt-2">What your selection produces</h4>
      <table className="w-full text-[13px]" data-testid="allocation-selection">
        <thead className="text-left text-ink-500">
          <tr>
            <th className="py-1 pr-3 font-medium">Asset class</th>
            <th className="py-1 pr-3 font-medium">Recorded</th>
            <th className="py-1 pr-3 font-medium">Proposed</th>
            <th className="py-1 pr-3 font-medium">Selected result</th>
            <th className="py-1 font-medium">Still to reach (against the proposed weight)</th>
          </tr>
        </thead>
        <tbody className="tabular">
          {rows.map((r) => (
            <tr key={r.assetClass} className="border-t border-ink-100">
              <td className="py-1 pr-3">{r.label}</td>
              <td className="py-1 pr-3">{pct(r.currentPct)}</td>
              <td className="py-1 pr-3">{pct(r.proposedPct)}</td>
              <td className="py-1 pr-3 font-medium">{pct(r.resultPct)}</td>
              <td className="py-1" data-testid={`allocation-gap-${r.assetClass}`}>
                {r.gapPts == null || Math.abs(r.gapPts) < 0.05 ? "—" : `${pts(r.gapPts)} (${money(r.gapAmount)})`}
                {r.noEligibleCandidate && <span className="block text-negative-600">No eligible candidate: a new security would be needed (not proposed in this version)</span>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="text-2xs text-ink-500 mt-1">
        Calculated by Stratovell&apos;s engines for the selected groups{existingActions ? `, together with the ${existingActions} action${existingActions === 1 ? "" : "s"} already in this alternative` : ""}. A gap is shown as a gap, never as achieved. Missing cost basis means any tax effect is unknown; none is estimated.
      </p>
    </div>
  );
}

/** #119 (review finding 3): figures shown on the card or in the answer that no engine result supports, and those that are only the proposal itself. */
function FigureFlags({ figures }: { figures: CopilotResult["figures"] }) {
  const unsupported = figures.unsupported ?? [];
  const proposal = figures.proposal ?? [];
  const requested = figures.requested ?? [];
  if (unsupported.length === 0 && proposal.length === 0 && requested.length === 0) return null;
  const plural = (n: number) => `${n} figure${n === 1 ? "" : "s"}`;
  return (
    <div role="note" className="rounded-md bg-warning-50 ring-1 ring-inset ring-warning-500/40 px-3 py-2 text-[13px] text-ink-800 space-y-0.5" data-testid="allocation-figure-flags">
      <p>
        {figures.matched} of {plural(figures.claims)} matched Stratovell&apos;s engine results.
      </p>
      {unsupported.length > 0 && <p>Figures not supported by Stratovell&apos;s engine results: {unsupported.join(", ")}. Check them before relying on this proposal.</p>}
      {proposal.length > 0 && <p>Figures that are the proposal itself (a judgment, or a gap measured against it), not engine results: {proposal.join(", ")}.</p>}
      {requested.length > 0 && <p>Amounts requested (a request, not a calculated value): {requested.join(", ")}.</p>}
    </div>
  );
}
