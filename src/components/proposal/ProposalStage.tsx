"use client";

import * as React from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ArrowRight, Bot, Check, ChevronRight, History, PenLine } from "lucide-react";
import { ClientOnly } from "@/components/layout/ClientOnly";
import { Badge } from "@/components/ui/Badge";
import { Card, CardBody } from "@/components/ui/Card";
import { Embedded } from "@/components/ui/stageContext";
import { CopilotWorkspace, useCopilotMode } from "@/components/copilot/CopilotWorkspace";
import { ClientBriefPanel } from "@/components/profile/ClientBriefPanel";
import { PortfolioChecks, findingQuestion } from "@/components/insights/PortfolioChecks";
import { takePendingQuestion } from "@/components/copilot/pendingQuestion";
import { focusAnchor } from "@/components/engagement/StageNav";
import { earlierQuestion } from "@/components/connector/shareStatus";
import { useProposalShare, type ProposalShare } from "./ProposalShare";
import { PrepareInputs } from "./PrepareInputs";
import { useNextAction } from "@/hooks/useNextAction";
import { useAtlasStore } from "@/store/useStore";
import { proposalStrip, STRIP_STEPS, type ProposalFacts, type ProposalStatus, type StripState, type StripStep } from "@/engines/proposalStatus";
import { sectionHref, stageHref } from "@/lib/legacyRoutes";
import { useFirmReturn } from "@/hooks/useFirmReturn";
import RecommendationsPage from "@/app/recommendations/page";
import { NEW_RECOMMENDATION_EVENT } from "@/components/recommendations/EmptyRecommendations";
import type { Insight } from "@/domain/types";
import { cn } from "@/utils/cn";

// Task 7: the Proposal stage as one continuous screen. Prepare with Claude (connect, share, answer its question,
// continue in Claude), review what came back beside the current portfolio (Keep current included), then approve and
// continue to Deliver. One status and one next step lead it; each part is the module it was before, unchanged in what
// it calculates and in every consent, revision and approval rule. Claude never approves anything here.

const TONE: Record<ProposalStatus, "neutral" | "gold" | "warning" | "positive" | "navy"> = {
  "Not started": "neutral",
  "Awaiting Claude": "navy",
  "Additional information required": "warning",
  "Draft out of date": "warning",
  "Draft ready for review": "gold",
  "Awaiting advisor approval": "gold",
  Approved: "positive",
  "Changed since approval": "warning",
  "Ready to deliver": "positive",
  Delivered: "positive",
};

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** One sentence under the status: what it means and where the advisor goes from here. */
function statusLine(status: ProposalStatus, f: ProposalFacts): string {
  // Review of #150: an issued version that still matches stays issued while newer work is under way here.
  const issued = f.latest?.current && f.latest.finalIssued && status !== "Delivered" ? ` Version ${f.latest.version} stays as issued until you approve version ${f.latest.version + 1}.` : "";
  return line(status, f) + issued;
}

function line(status: ProposalStatus, f: ProposalFacts): string {
  switch (status) {
    case "Not started":
      return "Prepare it with Claude, or write the recommendations yourself.";
    case "Awaiting Claude":
      return f.unsharedChanges ? "Claude has an earlier update. Share your changes, then continue in Claude." : "Claude has the latest update. Continue in your Claude conversation.";
    case "Additional information required":
      return "Claude asked a question. Answer it here, then share your answer.";
    case "Draft out of date":
      return "Claude's draft was prepared before your latest changes. Share the update so Claude can revise it, or review it as it is.";
    case "Draft ready for review":
      return "Claude's draft is back. Review it, then add what you accept.";
    case "Awaiting advisor approval":
      return `${plural(f.pending, "recommendation")} ${f.pending === 1 ? "waits" : "wait"} for your approval.`;
    case "Approved":
      return `${plural(f.approved, "recommendation")} approved. Use Approve version to save them as a version.`;
    case "Changed since approval":
      return "The facts changed after you approved. Review the proposal and approve it again.";
    case "Ready to deliver":
      return `Version ${f.latest?.version} matches the workspace. Continue to Deliver.`;
    case "Delivered":
      return `Version ${f.latest?.version}'s client PDF was issued.`;
  }
}

const STEP: Record<StripStep, { label: string; href: string }> = {
  prepare: { label: "Prepare", href: "#prepare" },
  claude: { label: "Claude", href: "#prepare" },
  review: { label: "Review", href: "#review" },
  approve: { label: "Approve", href: "#approve" },
};

function Strip({ strip }: { strip: Record<StripStep, StripState> }) {
  return (
    <ol className="mt-4 grid grid-cols-4 gap-1 sm:flex sm:gap-0" aria-label="Proposal steps" data-testid="proposal-strip">
      {STRIP_STEPS.map((s, i) => {
        const st = strip[s];
        return (
          <li key={s} className="flex min-w-0 items-center sm:flex-none" data-step={s} data-state={st}>
            <a
              href={STEP[s].href}
              aria-current={st === "current" ? "step" : undefined}
              onClick={(e) => {
                e.preventDefault();
                focusAnchor(STEP[s].href.slice(1));
              }}
              className={cn(
                "flex min-w-0 flex-col items-start gap-1 rounded-md px-1 py-1 text-[12px] sm:flex-row sm:items-center sm:gap-2 sm:px-2 sm:text-[13px]",
                st === "current" ? "font-semibold text-ink-900" : st === "done" ? "text-ink-700" : "text-ink-500",
                "hover:bg-ink-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-400",
              )}
            >
              <span
                aria-hidden
                className={cn(
                  "inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border text-[11px]",
                  st === "done" && "border-navy-900 bg-navy-900 text-white",
                  st === "current" && "border-gold-400 bg-gold-50 text-ink-900 ring-2 ring-gold-200",
                  st === "todo" && "border-ink-200 text-ink-500",
                  st === "skipped" && "border-dashed border-ink-300 text-ink-400",
                )}
              >
                {st === "done" ? <Check className="h-3 w-3" strokeWidth={3} /> : i + 1}
              </span>
              <span className="truncate">
                {STEP[s].label}
                {st === "skipped" && <span className="text-ink-400"> · not used</span>}
              </span>
              <span className="sr-only">{st === "done" ? " (done)" : st === "current" ? " (current step)" : st === "skipped" ? " (skipped)" : ""}</span>
            </a>
            {i < STRIP_STEPS.length - 1 && <span aria-hidden className="mx-1 hidden h-px w-6 bg-ink-200 sm:block" />}
          </li>
        );
      })}
    </ol>
  );
}

/** Final usability task 4: before anything exists, the two ways to start are equal first choices. */
const CHOICE_CLASS =
  "group flex min-h-11 w-full flex-col items-start gap-1 rounded-lg border border-ink-200 bg-white px-4 py-3 text-left transition-colors hover:border-navy-300 hover:bg-slatey-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-400 focus-visible:ring-offset-2";

/**
 * The first choices lead the screen only when nothing exists and nothing is under way, and only once the share state is
 * known (connector checked and, where it is available, the share list answered or failed), so a returning advisor with
 * a share never sees them flash. Without a connector they show at once.
 */
export function startChoicesVisible(p: { recommendations: number; status: ProposalStatus; share: { connector: ProposalShare["connector"]; list: Pick<ProposalShare["list"], "shares" | "failed"> } | null }): boolean {
  if (p.recommendations > 0 || p.status !== "Not started") return false;
  const s = p.share;
  if (!s) return true;
  if (!s.connector) return false;
  return !s.connector.available || s.list.shares !== null || s.list.failed;
}

export function StartChoices({ onClaude, onManual }: { onClaude: () => void; onManual: () => void }) {
  return (
    <section aria-label="How to start" className="mb-6" data-testid="start-choices">
      <div className="grid gap-3 sm:grid-cols-2">
        <button type="button" className={CHOICE_CLASS} onClick={onClaude} data-testid="start-choice-claude">
          <span className="flex items-center gap-2 text-[16px] font-semibold text-ink-900">
            <Bot className="h-4 w-4 text-navy-700" aria-hidden />
            Prepare with Claude
          </span>
          <span className="text-[13px] text-ink-600">Share this engagement with Claude and review the draft it returns.</span>
        </button>
        <button type="button" className={CHOICE_CLASS} onClick={onManual} data-testid="start-choice-manual">
          <span className="flex items-center gap-2 text-[16px] font-semibold text-ink-900">
            <PenLine className="h-4 w-4 text-navy-700" aria-hidden />
            Build it myself
          </span>
          <span className="text-[13px] text-ink-600">Write your own recommendations, with no Claude needed.</span>
        </button>
      </div>
    </section>
  );
}

function StepHeading({ id, n, title, children }: { id: string; n: number; title: string; children?: React.ReactNode }) {
  return (
    <div className="mb-3 flex flex-wrap items-baseline gap-x-3 gap-y-1">
      <h2 id={`${id}-h`} className="font-serif text-[20px] leading-tight text-ink-900 md:text-[22px]">
        <span className="mr-2 text-ink-400 tabular">{n}</span>
        {title}
      </h2>
      {children && <p className="text-[13px] text-ink-500">{children}</p>}
    </div>
  );
}

export default function ProposalStage() {
  return (
    <ClientOnly>
      {/* useSearchParams needs a Suspense boundary for the static build */}
      <React.Suspense fallback={null}>
        <Inner />
      </React.Suspense>
    </ClientOnly>
  );
}

function Inner() {
  const params = useSearchParams();
  const share = useProposalShare();
  const mode = useCopilotMode();
  const { proposal, status, view } = useNextAction();
  const firmReturn = useFirmReturn();
  const strip = proposalStrip(proposal);
  const connector = share?.connector ?? null;
  const hosted = mode?.mode === "hosted" || !!connector?.available;
  // A review link names its share. Without one, Task 7: the share's returned response (a question or a proposal) opens
  // here by itself, so it stays discoverable after moving between stages or reloading; the page doesn't jump to it.
  const linked = params?.get("share") ?? null;
  const opened = linked ?? (share?.current?.hasDraft ? share.current.id : null);
  // After an answer is shared, the server keeps only that Claude asked about an earlier update; the card says only that.
  const earlier = share?.current ? earlierQuestion(share.current) : null;
  const [initialQuestion] = React.useState(() => {
    const kept = takePendingQuestion();
    return params?.get("q") ?? kept ?? "";
  });
  const [prefill, setPrefill] = React.useState<{ text: string; seq: number } | null>(null);
  const checksRef = React.useRef<HTMLDetailsElement>(null);

  // ?step=review|approve (the recommendations' old address, readiness links) moves to that step; ?view=checks opens
  // Portfolio checks. Both follow the address as it changes.
  const step = params?.get("step");
  const checks = params?.get("view") === "checks";
  React.useEffect(() => {
    if (step === "review" || step === "approve" || step === "prepare") focusAnchor(step);
  }, [step]);
  React.useEffect(() => {
    if (!checks || !checksRef.current) return;
    checksRef.current.open = true;
    focusAnchor("portfolio-checks");
  }, [checks]);

  function analyze(i: Insight) {
    setPrefill((p) => ({ text: findingQuestion(i), seq: (p?.seq ?? 0) + 1 }));
    focusAnchor("prepare");
  }

  // Task 4: with nothing added yet and no Claude work under way, the two ways to start lead the screen.
  const recommendationCount = useAtlasStore((s) => s.recommendations.length);
  const choices = startChoicesVisible({ recommendations: recommendationCount, status, share });

  const items = view.byStage.proposal;
  const readyForDeliver = items.length === 0 && (status === "Approved" || status === "Ready to deliver" || status === "Delivered" || status === "Changed since approval");

  return (
    <div className="mx-auto max-w-5xl" data-testid="proposal-stage" data-status={status}>
      <header className="mb-6 border-b border-ink-100 pb-5">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <h1 className="font-serif text-[28px] leading-tight text-ink-900 md:text-[32px]">Proposal</h1>
          <Badge tone={TONE[status]} className="text-[11px]" data-testid="proposal-status" role="status">
            {status}
          </Badge>
        </div>
        <p className="mt-2 max-w-2xl text-[15px] text-ink-700" data-testid="proposal-status-line">
          {statusLine(status, proposal)}
        </p>
        <Strip strip={strip} />
      </header>

      <section id="prepare" aria-labelledby="prepare-h" className="scroll-mt-24 outline-none" tabIndex={-1}>
        {choices && <StartChoices onClaude={() => focusAnchor("claude-start")} onManual={() => {
              focusAnchor("review");
              window.dispatchEvent(new Event(NEW_RECOMMENDATION_EVENT));
            }} />}
        <div id="claude-start" className="scroll-mt-24 outline-none" tabIndex={-1}>
          <StepHeading id="prepare" n={1} title="Prepare with Claude">
            Connect Claude, share the engagement and answer its questions.{" "}
            {!choices && (
              <a
                href="#review"
                onClick={(e) => {
                  e.preventDefault();
                  focusAnchor("review");
                }}
                className="font-medium text-navy-700 hover:underline"
                data-testid="manual-path"
              >
                Or write the recommendations yourself
              </a>
            )}
          </StepHeading>
          {earlier && !proposal.questionOpen && (
            <div className="mb-3 flex gap-3 rounded-md bg-slatey-50 px-4 py-3 ring-1 ring-inset ring-ink-100" data-testid="earlier-question" role="note">
              <History className="mt-0.5 h-4 w-4 shrink-0 text-ink-500" aria-hidden />
              <div className="text-[13px] text-ink-700">
                <p className="font-semibold text-ink-900">{earlier.headline}</p>
                <p>{earlier.detail}</p>
                <p className="text-ink-500">{earlier.note}</p>
              </div>
            </div>
          )}
          <PrepareInputs />
          {!hosted && (
            <div className="mb-3">
              <ClientBriefPanel variant="compact" />
            </div>
          )}
          <Card>
            <CardBody>
              <CopilotWorkspace
                initialQuestion={initialQuestion}
                prefill={prefill}
                shareId={opened}
                jump={!!linked}
                update={params?.get("update") === "1"}
                connector={connector}
                shares={share?.list}
              />
            </CardBody>
          </Card>
        </div>
        <details ref={checksRef} id="portfolio-checks" className="group/checks mt-3 scroll-mt-24 rounded-md ring-1 ring-inset ring-ink-100 bg-paper" data-testid="portfolio-checks">
          <summary className="flex cursor-pointer list-none items-center gap-1.5 px-4 py-2.5 text-[13px] font-medium text-ink-700 hover:text-ink-900">
            <ChevronRight className="h-4 w-4 transition-transform group-open/checks:rotate-90" aria-hidden />
            Portfolio checks
          </summary>
          <div className="px-4 pb-4">
            <PortfolioChecks onAnalyze={analyze} />
          </div>
        </details>
      </section>

      <section id="review" aria-labelledby="review-h" className="mt-10 scroll-mt-24 outline-none" tabIndex={-1}>
        <StepHeading id="review" n={2} title="Review and compare">
          Current against proposed, Keep current included, with funding, tax and anything unresolved.{" "}
          <Link href={sectionHref("proposal", "allocation")} className="font-medium text-navy-700 hover:underline" data-testid="open-allocation-desk">
            Adjust the allocation
          </Link>
        </StepHeading>
        <Embedded.Provider value={true}>
          <RecommendationsPage />
        </Embedded.Provider>
      </section>

      <section id="approve" aria-labelledby="approve-h" className="mt-10 scroll-mt-24 outline-none" tabIndex={-1} data-testid="proposal-approve">
        <StepHeading id="approve" n={3} title="Approve and continue" />
        <Card>
          <CardBody className="space-y-4">
            <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <div>
                <dt className="text-[12px] text-ink-500">Approved for the PDF</dt>
                <dd className="font-serif text-[22px] text-ink-900 tabular" data-testid="approved-count">{proposal.approved}</dd>
              </div>
              <div>
                <dt className="text-[12px] text-ink-500">Waiting for your approval</dt>
                <dd className="font-serif text-[22px] text-ink-900 tabular" data-testid="pending-count">{proposal.pending}</dd>
              </div>
              {proposal.approvedStale && (
                <div className="col-span-2 sm:col-span-1">
                  <dt className="text-[12px] text-ink-500">Since approval</dt>
                  <dd className="text-[14px] font-medium text-warning-600" data-testid="approved-stale">The facts changed</dd>
                </div>
              )}
            </dl>
            {items.length > 0 && (
              <div>
                <p className="text-[13px] font-semibold text-ink-900">Still to resolve</p>
                <ul className="mt-1.5 space-y-1" data-testid="proposal-unresolved">
                  {items.map((i) => (
                    <li key={i.code} className="text-[13px] text-ink-700">
                      <Link href={firmReturn(stageHref(i.href))} className="text-navy-700 hover:underline">
                        {i.todo}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <div className="flex flex-wrap items-center gap-3 border-t border-ink-100 pt-4">
              <Link
                href={sectionHref("deliver")}
                className={cn(
                  "inline-flex h-10 items-center gap-1.5 rounded-md px-4 text-[14px] font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-400 focus-visible:ring-offset-2",
                  readyForDeliver ? "bg-navy-900 text-white hover:bg-navy-800" : "border border-ink-200 bg-white text-ink-800 hover:bg-slatey-50",
                )}
                data-testid="continue-to-deliver"
              >
                Continue to Deliver <ArrowRight className="h-4 w-4" aria-hidden />
              </Link>
              <p className="text-[12px] text-ink-500">Only you approve. Claude prepares drafts; it can&apos;t approve recommendations or versions, or issue documents.</p>
            </div>
          </CardBody>
        </Card>
      </section>
    </div>
  );
}
