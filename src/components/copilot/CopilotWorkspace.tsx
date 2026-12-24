"use client";

import * as React from "react";
import Link from "next/link";
import { Bot, Check, CircleAlert, CircleCheck, Eye, Send, Square, X } from "lucide-react";
import { candidateProblems, evaluateDesk } from "@/engines/allocationDesk";
import { normalizeHoldings } from "@/engines/normalizationEngine";
import { ADDED, ADDED_EARLIER, PREVIEW_ONLY, copilotRequest, deskHref, draftNow, draftNowLabel, previewPhase, reviewHref, scopeLabel, staleShareNotice } from "@/copilot/request";
import { currentEngagementId, SAMPLE_MODE, useAtlasStore } from "@/store/useStore";
import { readRegistry } from "@/engines/engagements";
import { reviewLinkRoute } from "@/engines/engagementShares";
import { Card, CardBody, CardHeader, CardTitle } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Textarea } from "@/components/ui/Input";
import { formatCurrency } from "@/utils/formatting";
import { clientBrief } from "@/engines/clientDiscovery";
import { cn } from "@/utils/cn";
import { LiveSessionBar, liveReady, type LiveInfo, type LiveRunInfo } from "./LiveSessionBar";
import { ConnectClaude } from "./ConnectClaude";
import { HostedConnection, hostedReady } from "./HostedConnection";
import { AnalysisInputs } from "./AnalysisInputs";
import type { HostedInfo } from "@/server/hosted/hosted";
import { useCopilotMode } from "./copilotMode";
export { useCopilotMode, inAppClaudeApplies } from "./copilotMode";
import { MiniMarkdown } from "./MiniMarkdown";
import type { LocalInfo } from "@/copilot/localConnect";
import type { Recommendation } from "@/domain/types";
import type { CopilotMode, CopilotResult, RunStatus } from "@/copilot/agent";
import type { RunAs } from "@/copilot/snapshot";
import { originLabel } from "@/engines/recommendationOrigin";
import { AllocationProposal } from "./AllocationProposal";
import { ProposalStart } from "./ProposalStart";
import { ClientBriefPanel } from "@/components/profile/ClientBriefPanel";
import { CONTINUE_PROMPT, openShare, rememberActiveShare, useShares, type ConnectorStatus } from "@/components/connector/useConnector";
import type { ShareView } from "@/server/connector/connector";
import { unmaskShareResult } from "@/copilot/connectorMask";
import { currentShare, draftKeyOf, draftProvenanceLine, shareResponseIgnored, shareResultStep, shareStateFor, type ShareState, type ShownResult } from "@/components/connector/shareState";
import { householdNameOf } from "@/components/onboarding/HouseholdAccounts";
import { connectorBadge, questionHref, workFactsOf } from "./proposalStep";
import { useNextAction } from "@/hooks/useNextAction";
import { ClaudeWorkNote } from "@/components/proposal/ClaudeWorkNote";
import { answeredRows, factsOf, questionRows, withFactsWhenAsked } from "@/copilot/questionFacts";
import { questionFields } from "@/copilot/questionFields";
import type { AllocationRunView } from "@/copilot/tools";
import { LayoutGrid } from "lucide-react";
import { RequiredDiscoveryCount } from "@/components/profile/RequiredDiscoveryCount";

/** #119: the request the Prepare allocation proposal action sends (the task instruction is the server's). */
export const ALLOCATION_QUESTION = "Prepare allocation proposal";

/** #119 on the hosted site: why Prepare allocation proposal can't run yet for this visitor (it never runs as the scripted example). */
export function hostedAllocationNote(h: HostedInfo | null | undefined): string {
  const tail = "The scripted example doesn't prepare one.";
  if (!h?.available) return `Claude isn't connected on this site, so an allocation proposal can't be prepared here. ${tail}`;
  if (!h.user) return `Sign in, connect your own Anthropic API key and start a session to prepare an allocation proposal. ${tail}`;
  if (h.provider !== "fake" && h.connection?.status !== "saved" && h.connection?.status !== "verified") return `Connect your own Anthropic API key and start a session to prepare an allocation proposal. ${tail}`;
  if (h.session?.runInProgress) return `An analysis is already running in your session. ${tail}`;
  return `Start a session (with your spending limit) to prepare an allocation proposal. ${tail}`;
}

// The Copilot conversation, shared by the Copilot page and the allocation
// desk's side panel. A question runs only when the advisor asks: mounting or
// opening it sends nothing but the mode lookup. Drafts are a preview until the
// advisor adds them to the working draft, and adding never approves anything.

export const SUGGESTIONS = [
  "Summarize this client's portfolio and the biggest issues",
  "Draft recommendations for the top risks",
  "Is this proposal ready to send? What's blocking the PDF?",
];

const TOOL_LABELS: Record<string, string> = {
  get_portfolio_overview: "Read portfolio overview",
  get_scope_overview: "Read the alternative's scope (allocation desk)",
  list_insights: "Read the portfolio checks",
  get_holding: "Inspected holding",
  simulate_recommendation: "Simulated in proposal engine",
  simulate_scope_change: "Simulated in the alternative (allocation desk)",
  check_proposal_readiness: "Ran readiness checklist",
  draft_recommendation: "Prepared a draft (preview only)",
  propose_allocation: "Returned the allocation decision (checked by the engines; preview only)",
};

export const MODE_LABEL: Record<CopilotMode, string> = {
  demo: "Scripted demo · no model",
  test: "Test provider · not a model",
  live: "Live · Claude",
  hosted: "Claude · your own key",
};
export const MODE_HINT: Record<CopilotMode, string> = {
  demo: "A fixed script calls the same engine tools as the live agent. No model writes these answers.",
  test: "A deterministic test provider runs through the real agent loop and tools. It is not a model and makes no API calls.",
  live: "Portfolio calculations use shared deterministic engines. Stratovell AI checks the figures Claude states against tool results; unsupported or unchecked claims are flagged for advisor review.",
  hosted: "Claude analysis runs only for a signed-in user, with their own API key and a session they started. The scripted example is a separate, labelled action.",
};

const STATUS_LABEL: Record<RunStatus, string> = {
  completed: "Completed",
  refused: "Declined by the model",
  truncated: "Cut off",
  turn_limit: "Step limit reached",
  tool_limit: "Tool-call limit reached",
  budget_exceeded: "Output budget reached",
  deadline: "Time limit reached",
  cancelled: "Cancelled",
  failed: "Failed",
};


/** Launch: the Proposal page's question box only where something other than the scripted example answers it. */
export function inAppAskOffered(p: { hostedPage: boolean; run: ReturnType<typeof analysisRun> }): boolean {
  return !p.hostedPage || (!!p.run && p.run.runAs !== "scripted_example");
}

/**
 * What "Analyze" runs here, from the server's actual mode and provider. Only
 * a live Anthropic session is Claude; the scripted example and the test
 * provider are separate, labelled runs the advisor chooses.
 */
export function analysisRun(m: { mode: CopilotMode; live: Pick<LiveInfo, "provider"> | null; hosted?: HostedInfo | null } | null): { runAs: RunAs; claudeAvailable: boolean; label: string; testId: string; note: string | null; hostedSignIn?: boolean } | null {
  if (!m) return null;
  // #113: on the hosted site, Claude runs only for a signed-in user with their own key and an active session.
  // Until then the run on offer is the labelled scripted example, never presented as Claude.
  if (m.mode === "hosted") {
    if (hostedReady(m.hosted))
      return m.hosted?.provider === "fake"
        ? { runAs: "test_provider", claudeAvailable: false, label: "Analyze with the test provider", testId: "analyze-portfolio", note: "This server answers with the deterministic test provider, not Claude. Its drafts are labelled as test examples." }
        : { runAs: "claude", claudeAvailable: true, label: "Run Claude analysis", testId: "analyze-portfolio", note: null };
    return {
      runAs: "scripted_example",
      claudeAvailable: false,
      label: "Run the scripted example",
      testId: "run-scripted-example",
      hostedSignIn: true,
      note: "Claude isn't connected for you yet: sign in and connect your own Anthropic API key to run Claude analysis. The scripted example is a fixed script over the same engine tools, labelled as an example; it isn't Claude's analysis of this client.",
    };
  }
  if (m.mode === "demo")
    return {
      runAs: "scripted_example",
      claudeAvailable: false,
      label: "Run the scripted example",
      testId: "run-scripted-example",
      note: "Claude isn't connected here, so Stratovell AI generates no recommendations for this client. In local Stratovell, connect Claude to analyze the portfolio. This hosted demo can run a scripted example instead: a fixed script over the same engine tools, labelled as an example. It is not Claude's analysis of this client.",
    };
  if (m.mode === "test" || m.live?.provider === "fake")
    return {
      runAs: "test_provider",
      claudeAvailable: false,
      label: "Analyze with the test provider",
      testId: "analyze-portfolio",
      note: "This server answers with the deterministic test provider, not Claude. Its drafts are labelled as test examples.",
    };
  return { runAs: "claude", claudeAvailable: true, label: "Analyze portfolio", testId: "analyze-portfolio", note: null };
}

/**
 * When the question in the box isn't the one the answer below answered: says
 * so, and that nothing has run for the new one. Null when they're the same.
 */
export function answeredQuestionNote(asked: string | null, current: string): string | null {
  if (asked == null || asked.trim() === current.trim()) return null;
  return "The answer below is to your earlier question, shown above it. Nothing has run for the question in the box; run it to analyze it.";
}

export function ModeBadge({ mode, model, live, hosted }: { mode: CopilotMode; model: string | null; live?: LiveInfo | null; hosted?: HostedInfo | null }) {
  if (mode === "hosted") {
    const ready = hostedReady(hosted);
    return (
      <Badge tone={ready ? (hosted?.provider === "fake" ? "warning" : "positive") : "gold"} className="whitespace-nowrap" title={MODE_HINT.hosted} data-testid="copilot-mode">
        {!ready ? "Scripted demonstration · Claude is not connected" : hosted?.provider === "fake" ? `Test provider · ${model ?? ""}` : `Claude · ${model ?? ""}`}
      </Badge>
    );
  }
  const fake = mode === "live" && live?.provider === "fake";
  return (
    <Badge tone={mode === "live" && !fake ? "positive" : mode === "demo" ? "gold" : "warning"} className="whitespace-nowrap" title={fake ? "The live session's controls with the deterministic test provider: no API calls." : MODE_HINT[mode]} data-testid="copilot-mode">
      {fake ? "Live session · fake provider" : MODE_LABEL[mode]}
      {mode !== "demo" && model ? ` · ${model}` : ""}
    </Badge>
  );
}

/** The connector's state for the engagement open here, from this browser's shares (see connectorBadge). */
export function ConnectorBadge({ shares }: { shares: { id: string; engagement: ShareView["engagement"]; hasDraft: boolean; createdAt: string; expiresAt: string }[] | null }) {
  const clientId = useAtlasStore((s) => s.client.id);
  const alternativeId = useAtlasStore((s) => s.workingDraft.id);
  // The badge reads whether a live share exists, not whether it is current; the revision isn't needed here.
  const share = shares ? currentShare(shares, { clientId, alternativeId, sampleMode: SAMPLE_MODE, inputRevision: "" }) : null;
  const b = connectorBadge(share, shares !== null);
  return (
    <Badge tone={b.tone} className="whitespace-nowrap" title={b.title} data-testid="copilot-mode" data-connector="true">
      {b.label}
    </Badge>
  );
}

export function CopilotWorkspace({
  initialQuestion = "",
  prefill = null,
  variant = "page",
  onAdded,
  onReveal,
  shareId: shareParam = null,
  update: updateParam = false,
  connector = null,
  shares: sharesProp,
  jump = true,
}: {
  /** Task 7: false when the share was opened for the advisor (not from a review link): its draft shows, the page stays put. */
  jump?: boolean;
  initialQuestion?: string;
  /** Replaces only the question in the box (each new `seq` once); the conversation, answer and drafts stay. Nothing runs. */
  prefill?: { text: string; seq: number } | null;
  /** "panel" stacks everything in one narrow column. */
  variant?: "page" | "panel";
  /** Called with the IDs just added to the working draft. */
  onAdded?: (ids: string[]) => void;
  /** Inside the allocation desk: show these actions on the desk itself (instead of linking to it). */
  onReveal?: (ids: string[]) => void;
  /** #123: the Use in Claude share this page was opened for (/copilot?share=<id>), from the page's search params. */
  shareId?: string | null;
  /** #123: open that share's update for consent in place (/copilot?share=<id>&update=1, e.g. from Client objectives). */
  update?: boolean;
  /** #123: Use in Claude's status on this site, read by the page (null while checking, or in the panel). */
  connector?: ConnectorStatus | null;
  /** This browser's shares, when the page already reads them (for its badge); read here otherwise. */
  shares?: { shares: ShareView[] | null; failed?: boolean; refresh: () => void };
}) {
  const state = useAtlasStore();
  const accept = useAtlasStore((s) => s.acceptAgentDrafts);
  const mode = useCopilotMode();
  const [question, setQuestion] = React.useState(initialQuestion.slice(0, 2000));
  // The question the current answer (or the request in flight) is for.
  const [asked, setAsked] = React.useState<string | null>(null);
  const prefillSeq = prefill?.seq;
  React.useEffect(() => {
    if (prefill) setQuestion(prefill.text.slice(0, 2000));
    // Only a new prefill replaces the question; the text itself isn't a trigger.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefillSeq]);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [result, setResult] = React.useState<CopilotResult | null>(null);
  const [selected, setSelected] = React.useState<Set<string>>(new Set());
  const [note, setNote] = React.useState<{ tone: "info" | "error"; text: string } | null>(null);
  // What this answer added, as history: where those actions are now is read from the workspace.
  const [addedHere, setAddedHere] = React.useState<Set<string>>(new Set());
  // Live mode: what the last run used, as the server reported it.
  const [lastRun, setLastRun] = React.useState<LiveRunInfo | null>(null);
  const abort = React.useRef<AbortController | null>(null);
  React.useEffect(() => () => abort.current?.abort(), []);

  const request = React.useMemo(() => copilotRequest(state, ""), [state]);
  const context = request.context;
  const scope = scopeLabel(state.accounts, state.workingDraft);
  // The preview belongs to the inputs it was computed on; any later edit makes it stale.
  const stale = result ? result.context.inputRevision !== context.inputRevision || result.context.alternativeId !== context.alternativeId || result.context.clientId !== context.clientId : false;
  const existing = React.useMemo(() => new Set(state.recommendations.map((r) => r.id)), [state.recommendations]);

  const run = analysisRun(mode);

  async function ask(q: string, runAs: RunAs | undefined = run?.runAs, task?: "allocation_proposal") {
    const text = q.trim();
    if (!text || loading || !run || !runAs) return;
    if (!task) setQuestion(text);
    setAsked(text);
    setLoading(true);
    setError(null);
    setResult(null);
    // An analysis the advisor starts here replaces a share's draft on the page, and a refresh of the share keeps it.
    resultFrom.current = "run";
    setNote(null);
    setAddedHere(new Set());
    const controller = new AbortController();
    abort.current = controller;
    try {
      const res = await fetch("/api/copilot", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({ ...request, question: text, runAs, ...(task ? { task } : {}) }),
      });
      const data = await res.json();
      if (data.live && "run" in data.live) setLastRun(data.live as LiveRunInfo);
      if (!res.ok) throw new Error(data.error ?? `Request failed (${res.status})`);
      const r = data as CopilotResult;
      // Codex's review of 54743d3 (finding 4): a question is measured against the facts the analysis read.
      setResult(withFactsWhenAsked(r, factsOf(request.snapshot)));
      setSelected(new Set(r.drafts.map((d) => d.id)));
    } catch (e) {
      setError(controller.signal.aborted ? "Cancelled. Nothing was added." : (e as Error).message);
    } finally {
      abort.current = null;
      setLoading(false);
      // Live mode: the session's counters are the server's; re-read them after every request.
      if (mode?.mode === "live" || mode?.mode === "hosted") mode.refresh();
    }
  }

  function addSelected(ids: Set<string> = selected) {
    if (!result) return;
    const drafts = result.drafts.filter((d) => ids.has(d.id));
    const r = accept(drafts, result.context);
    if (!r.ok) {
      setNote({ tone: "error", text: r.error });
      return;
    }
    setNote(r.added.length > 0 ? (r.skipped.length ? { tone: "info", text: `${r.skipped.length} already in the working draft.` } : null) : { tone: "info", text: "Already in the working draft; nothing changed." });
    if (r.added.length > 0) {
      setAddedHere((s) => new Set([...s, ...r.added]));
      onAdded?.(r.added);
    }
  }

  const shownMode = result?.mode ?? mode?.mode ?? null;
  const panel = variant === "panel";
  // Live mode asks only through an active session of this browser, one run at a time.
  const liveBlocked = (mode?.mode === "live" && !liveReady(mode.live)) || (mode?.mode === "hosted" && run?.runAs !== "scripted_example" && !hostedReady(mode.hosted));
  // #113: on the hosted site the scripted example stays a separate action next to the user's own analysis.
  const scriptedToo = mode?.mode === "hosted" && run?.runAs !== "scripted_example";
  // #123: the page leads with one card and one primary action (ProposalStart) wherever Claude can be used from it: Use in
  // Claude, or the hosted API-key path. The panel keeps its compact layout.
  const hostedPage = !panel && (mode?.mode === "hosted" || !!connector?.available);
  const reviewReady = !!(result?.allocation && result.allocation.addable && !stale);
  // #123 (Codex review of #125, finding 4): a draft returned through Use in Claude opens from its own review link,
  // /copilot?share=<id>, never by guessing. The server checks this browser's owner key; the page then checks that the
  // share is for the engagement and alternative open here and says plainly when it isn't, or was stopped or expired.
  const clientId = state.client.id;
  const alternativeId = state.workingDraft.id;
  const setActiveDraft = useAtlasStore((s) => s.setActiveDraft);
  // A draft the advisor discarded here isn't shown again in this view (the share itself stays until stopped or expired).
  const discardedShares = React.useRef(new Set<string>());
  // Codex's re-review of d2945da, finding 2: shares stopped from this page. The open one's unadded draft is cleared at
  // once, without waiting for navigation or focus; actions already added stay in the workspace.
  const stoppedShares = React.useRef(new Set<string>());
  const [fromShare, setFromShare] = React.useState<string | null>(null);
  // Codex's review of 58c81df, finding 6: where the opened draft came from (the update it was returned for, or before tracking).
  const [provenance, setProvenance] = React.useState<string | null>(null);
  // Task 6: the update Claude's question on the page was asked about; an update after it carries the answer.
  const [askedRevision, setAskedRevision] = React.useState(0);
  // Codex's review of 8136cd5, finding 1: where the result on the page came from. A review link binds the page to the
  // grant it names: the share's draft (Task 6: its share and the update it was returned for), "run" for an analysis the
  // advisor started here afterwards, or null.
  const resultFrom = React.useRef<ShownResult>(null);
  const fromId = () => (resultFrom.current && resultFrom.current !== "run" ? resultFrom.current.shareId : null);
  // Task 6: lookups apply in the order they were made; an answer to an earlier one is ignored.
  const lookups = React.useRef({ asked: 0, applied: 0 });
  const lookAgain = React.useRef<() => void>(() => {});
  // From the page (useSearchParams), not window.location: on an in-app link the address may not have changed yet.
  const shareId = shareParam;
  const [share, setShare] = React.useState<ShareState | null>(shareId ? { state: "loading" } : null);
  // The live Claude web test (3 Dec 2026): a returned review link lands on the draft itself, not on a button above it.
  // Only the first display of a share's draft moves the page; adding and approving stay the advisor's explicit actions.
  const [jumpToDraft, setJumpToDraft] = React.useState(false);
  const clearShareResult = React.useCallback(() => {
    resultFrom.current = null;
    setResult(null);
    setSelected(new Set());
    setAddedHere(new Set());
    setNote(null);
    setFromShare(null);
    setProvenance(null);
  }, []);
  React.useEffect(() => {
    if (!hostedPage || !shareId) return;
    // Opening another share in this tab: nothing the previous grant (or an earlier run) supplied stays actionable.
    if (fromId() !== shareId) {
      clearShareResult();
      setShare({ state: "loading" });
    }
    if (discardedShares.current.has(shareId)) return;
    let live = true;
    // Codex's re-review of 663a60d: a refresh already in flight when the share is stopped (or its draft discarded)
    // can answer afterwards with what it read before. Its answer, success or error, is ignored, so the stopped draft
    // can't come back.
    const ignored = () => shareResponseIgnored(shareId, { live, stopped: stoppedShares.current, discarded: discardedShares.current });
    const look = () => {
      if (discardedShares.current.has(shareId)) return;
      if (stoppedShares.current.has(shareId)) {
        if (fromId() === shareId) clearShareResult();
        return setShare({ state: "stopped" });
      }
      const seq = ++lookups.current.asked;
      openShare(shareId).then((lookup) => {
        if (ignored() || seq < lookups.current.applied) return;
        lookups.current.applied = seq;
        // Multiple clients (4.3): a review link opens the engagement its share was made from. Checked before anything
        // else, so another client's share (even one still waiting for Claude) is never shown, kept or acted on here.
        if (lookup.kind === "ok" && !!lookup.share.engagement.fromSample === SAMPLE_MODE) {
          const reg = readRegistry(window.localStorage);
          const route = reviewLinkRoute(reg.ok ? reg.registry : null, lookup.share.engagement, { clientId, engagementId: currentEngagementId() });
          if (route.kind === "open") {
            const u = new URL(window.location.href);
            u.searchParams.set("e", route.engagementId);
            return void window.location.assign(u.toString());
          }
          if (route.kind === "absent") return setShare({ state: "other_engagement" });
        }
        const next = shareStateFor(lookup, { clientId, alternativeId, sampleMode: SAMPLE_MODE, alternativeIds: state.alternatives.map((a) => a.id) });
        // Task 6 (Codex): a failed lookup proves nothing about the share. What the page shows stays, with Check again.
        if (next.state === "unchecked") return setShare(next);
        if (next.state !== "gone") rememberActiveShare(shareId);
        const r = lookup.kind === "ok" ? lookup.share : null;
        const key = r ? draftKeyOf(shareId, r) : null;
        const step = shareResultStep(resultFrom.current, {
          shareId,
          available: next.state === "ok" && !!r?.result,
          waiting: next.state === "waiting",
          key,
          revision: r?.decision?.revision ?? 0,
          latestRevision: r?.revision ?? 0,
        });
        if (step === "ignore") return;
        if (step === "clear") clearShareResult();
        // The answered question stays on the page, as answered, while Claude works on the next update.
        if (step === "keep_answered") return setShare({ state: "ok" });
        if (next.state !== "ok" || !r?.result) return setShare(next);
        // Codex re-review of #125, finding 2: the draft speaks in share-scoped IDs and labels; map it back to this
        // workspace (and recompute a strategy's basis here) before the advisor sees or adds it.
        const mapped = unmaskShareResult(r.result, r.engagement, copilotRequest(state, "").snapshot, r.index);
        if (!mapped.ok) {
          if (fromId() === shareId) clearShareResult();
          return setShare({ state: "unmatched" });
        }
        setShare(next);
        // A refresh of the same draft keeps what the advisor is working on (its Add state); a new draft replaces it.
        if (step !== "show") return;
        const found = mapped.result;
        resultFrom.current = { key: key!, shareId, revision: r.decision?.revision ?? 0, question: found.allocation?.outcome === "ask" };
        // A question returned before update tracking is taken as asked about the update the share is at now.
        setAskedRevision(r.decision?.revision || r.revision || 1);
        setProvenance(draftProvenanceLine(r));
        setFromShare(shareId);
        setResult(found);
        setSelected(new Set(found.drafts.map((d) => d.id)));
        setAddedHere(new Set());
        setAsked(ALLOCATION_QUESTION);
        // Task 5: a ?update=1 link asked for the share control, so the page stays there rather than jumping to the draft.
        if (!updateParam && jump) setJumpToDraft(true);
      });
    };
    look();
    lookAgain.current = look;
    window.addEventListener("focus", look);
    return () => {
      live = false;
      window.removeEventListener("focus", look);
    };
    // state.alternatives is read for the message only; the check reruns when the client or the active alternative changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hostedPage, shareId, clientId, alternativeId]);
  // #123: this browser's shares, the one for the engagement and proposal open here, and where its AI-prepared actions
  // stand: they decide the page's one primary action.
  const ownShares = useShares(hostedPage && !!connector?.available && !sharesProp);
  const { shares, failed: sharesFailed, refresh: refreshShares } = sharesProp && hostedPage && !!connector?.available ? sharesProp : ownShares;
  // The share named in the review link is the current one (or none): never a newer share for the same proposal.
  const viewing = hostedPage ? shareId : null;
  const current = currentShare(shares, { clientId, alternativeId, sampleMode: SAMPLE_MODE, inputRevision: context.inputRevision, opened: viewing });
  // Review of #150: the same facts as the proposal status, the next action and the pill.
  const { proposal: facts } = useNextAction();
  const pendingIds = React.useMemo(() => {
    const members = new Set(state.workingDraft.memberIds);
    return state.recommendations.filter((r) => members.has(r.id) && !r.approvedByAdvisor && r.status !== "excluded").map((r) => r.id);
  }, [state.recommendations, state.workingDraft.memberIds]);
  const work = workFactsOf(facts, pendingIds);
  const [updating, setUpdating] = React.useState<string | null>(updateParam && shareParam ? shareParam : null);
  function onStopped(id: string) {
    stoppedShares.current.add(id);
    setUpdating((u) => (u === id ? null : u));
    // Stopping another share (B while viewing A) leaves the open proposal as it is.
    if (id !== viewing) return;
    if (fromId() === id) clearShareResult();
    setShare({ state: "stopped" });
  }
  React.useEffect(() => {
    // Client objectives' continue link leads back to sharing the update through this share.
    if (current) rememberActiveShare(current.id);
  }, [current?.id]);
  const drafts = [state.workingDraft, ...state.alternatives].map((d) => ({ id: d.id, name: d.name }));
  // Codex review of #124, finding 3: the next step after a result stays visible. Adding changes the workspace (so the
  // preview itself goes stale, as any edit makes it), but what was added still needs approval; a clarifying question
  // needs an answer where the brief is recorded. Unrelated edits still make an unadded preview stale.
  const addedPendingIds = [...addedHere].filter((id) => state.recommendations.some((r) => r.id === id && !r.approvedByAdvisor && r.status !== "excluded"));
  const asking = result?.allocation?.outcome === "ask" && result.allocation.question ? result.allocation.question : null;
  // Advisor UX phase 1: a question about facts Stratovell records is answered on its card, below. Once answered, a
  // question that came through Use in Claude leads to sharing the answer through that share. Codex's review of
  // 54743d3 (finding 4): "answered" means a fact the card shows now differs from the one Claude had when it asked; an
  // unrelated edit makes the result stale but answers nothing.
  // Task 6: the card answers any question whose fields Stratovell records (withdrawal, retain, objectives, tax facts).
  const answerHere = !!asking && questionFields(asking).length > 0;
  const askingRows = answerHere ? questionRows(asking!.text, asking!.about, state, result?.context.scopeAccountIds ?? null) : null;
  const answeredHere = !!askingRows && answeredRows(askingRows, asking!.about?.factsWhenAsked).length > 0;
  const answeredForShare = answeredHere && !!fromShare;
  // Task 6: a question that came through a share is answered and shared on its card, with the share's confirmed status.
  const fromView = fromShare ? (shares?.find((x) => x.id === fromShare) ?? null) : null;
  const cardShare = asking && fromShare && fromView ? { view: fromView, askedRevision, grantHours: connector?.grantHours ?? 24, refresh: refreshShares, onEnded: () => refreshShares(), unchecked: sharesFailed } : null;
  const askNow = asking && (!stale || answeredForShare || !!cardShare) ? asking : null;
  function toAnswerCard() {
    const go = () => {
      const target = document.getElementById("question-answers");
      if (!target) return;
      target.scrollIntoView({ behavior: "smooth", block: "start" });
      target.focus({ preventScroll: true });
    };
    window.setTimeout(go, 0);
  }
  const after = {
    ...(reviewReady ? { review: { onReview: review } } : {}),
    ...(askNow
      ? {
          question: {
            text: askNow.text,
            href: questionHref(askNow.text, result?.allocation?.objectiveRefs),
            viaConnector: !!fromShare,
            ...(answerHere ? { answerHere: true, answered: answeredForShare, unclear: !!askingRows?.unresolved.length, onAnswer: () => toAnswerCard() } : {}),
            ...(cardShare ? { card: true } : {}),
          },
        }
      : {}),
    ...(addedPendingIds.length ? { added: { pending: addedPendingIds.length, href: reviewHref(addedPendingIds) } } : {}),
  };
  function review() {
    document.getElementById("allocation-review")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }
  React.useEffect(() => {
    if (!jumpToDraft || !result) return;
    setJumpToDraft(false);
    const target = document.getElementById("allocation-review");
    if (!target) return;
    target.scrollIntoView({ block: "start" });
    target.focus({ preventScroll: true });
  }, [jumpToDraft, result]);

  return (
    <div className="space-y-3">
      {hostedPage && share && shareId && !(share.state === "ok" && !(result && staleShareNotice(result.drafts, existing, stale, addedHere) && !answeredForShare && !cardShare)) && (
        <ShareNotice
          share={share}
          shareId={shareId}
          stale={share.state === "ok" && !!result && staleShareNotice(result.drafts, existing, stale, addedHere) && !cardShare}
          onUpdate={() => setUpdating(shareId)}
          onCheckAgain={() => lookAgain.current()}
          onSwitch={(id) => {
            setActiveDraft(id);
            setShare({ state: "loading" });
          }}
        />
      )}
      {hostedPage && mode && (
        <ProposalStart
          info={mode.hosted}
          onChanged={mode.refresh}
          clientName={householdNameOf(state.client) ?? ""}
          briefLine={<RequiredDiscoveryCount />}
          inSample={SAMPLE_MODE}
          scope={scope}
          question={question}
          onPrepare={() => run && ask(ALLOCATION_QUESTION, run.runAs, "allocation_proposal")}
          preparing={loading && asked === ALLOCATION_QUESTION}
          after={after}
          sample={{ inPlace: SAMPLE_MODE, onRun: () => ask(question.trim() || SUGGESTIONS[0], "scripted_example") }}
          claude={{ status: connector, shares, failed: sharesFailed, refresh: refreshShares, current, here: { clientId, alternativeId, sampleMode: SAMPLE_MODE, drafts }, updating, setUpdating, viewing, onStopped }}
          work={work}
          details={
            <>
              <ClientBriefPanel variant="compact" />
              <AnalysisInputs hostedOrLive />
              <p className="text-2xs text-ink-500" data-testid="proposal-technical">
                {MODE_HINT[mode.mode]} {mode.mode !== "demo" && mode.model ? `Model: ${mode.model}.` : ""}
              </p>
            </>
          }
        />
      )}
      {!hostedPage && (
      <div className="rounded-md bg-slatey-50 ring-1 ring-inset ring-ink-100 px-3 py-2 text-[13px] text-ink-700" data-testid="copilot-context">
        <div className={cn("flex gap-x-6 gap-y-1", panel ? "flex-col" : "flex-wrap")}>
          <span>
            <span className="text-ink-500">Asking about </span>
            <strong className="text-ink-900">{state.workingDraft.name}</strong>
            {!panel && <span className="text-ink-500"> for {householdNameOf(state.client) ?? "an unnamed client"}</span>}
          </span>
          <span data-testid="copilot-scope" title={scope.text}>
            <span className="text-ink-500">Scope </span>
            {scope.short}
          </span>
        </div>
        {shownMode && (
          <div className="mt-1.5 flex flex-wrap items-center gap-2 text-2xs text-ink-500">
            {panel && mode && <ModeBadge mode={shownMode} model={mode.model} live={mode.live} hosted={mode.hosted} />}
            <span>{shownMode === "live" && mode?.live?.provider === "fake" ? "Live session with the fake provider: the session's controls and counters are real, but the deterministic test provider answers. No model, no API calls." : MODE_HINT[shownMode]}</span>
          </div>
        )}
      </div>
      )}

      {panel && <BriefLine />}

      {run?.note && !hostedPage && (
        <div role="note" className="rounded-md bg-warning-50 ring-1 ring-inset ring-warning-500/40 px-3 py-2 text-[13px] text-ink-800" data-testid="copilot-not-claude">
          {run.note}
        </div>
      )}

      {mode?.mode === "hosted" && !hostedPage && (
        <div className="rounded-md ring-1 ring-inset ring-ink-100 bg-white px-3 py-3" data-testid="hosted-card">
          <HostedConnection info={mode.hosted} onChanged={mode.refresh} lastRun={lastRun} compact={panel} />
        </div>
      )}
      {!panel && !hostedPage && <AnalysisInputs hostedOrLive={mode?.mode === "hosted" || mode?.mode === "live"} />}
      {mode?.mode === "live" && mode.live && <ConnectClaude live={mode.live} local={mode.local} onChanged={mode.refresh} />}
      {mode?.mode === "live" && <LiveSessionBar live={mode.live ?? { available: false, reasons: ["Live session status couldn't be read."], provider: null, session: null }} lastRun={lastRun} onChanged={mode.refresh} />}

      {/* Launch: on the advisor's own engagement, no question box that only the scripted example would answer. */}
      {(SAMPLE_MODE || inAppAskOffered({ hostedPage, run })) && (
      <div className="space-y-2">
        {hostedPage && (
          <h3 className="pt-1 text-[13px] font-semibold text-ink-700" data-testid="copilot-question-heading">
            Or ask about this client
          </h3>
        )}
        <Textarea
          rows={3}
          value={question}
          aria-label="Question for Stratovell AI"
          placeholder="e.g. Which positions create the most concentration risk in this scope, and what would trimming them do?"
          onChange={(e) => setQuestion(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) ask(question);
          }}
        />
        <div className="flex flex-wrap items-center gap-2">
          <Button onClick={() => ask(question)} loading={loading} disabled={!question.trim() || liveBlocked || !run} iconLeft={<Send className="h-4 w-4" />} data-testid={run?.testId ?? "analyze-portfolio"} variant={run && !run.claudeAvailable && run.runAs === "scripted_example" ? "secondary" : undefined}>
            {run?.label ?? "Analyze portfolio"}
          </Button>
          {scriptedToo && (
            <Button variant="secondary" onClick={() => ask(question, "scripted_example")} disabled={!question.trim() || loading} data-testid="run-scripted-example">
              Run the scripted example
            </Button>
          )}
          {loading && (
            <Button variant="secondary" onClick={() => abort.current?.abort()} iconLeft={<Square className="h-4 w-4" />}>
              Cancel
            </Button>
          )}
          <span className="text-2xs text-ink-500">Nothing runs until you choose {run?.label ?? "Analyze portfolio"}. Ctrl+Enter also runs it.</span>
        </div>
        {/* #119: one advisor workflow from the reviewed brief and the selected accounts; not offered by the scripted demo. */}
        {run && run.runAs !== "scripted_example" && !hostedPage && (
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              onClick={() => ask(ALLOCATION_QUESTION, run.runAs, "allocation_proposal")}
              loading={loading}
              disabled={liveBlocked}
              iconLeft={<LayoutGrid className="h-4 w-4" />}
              data-testid="prepare-allocation"
            >
              Prepare allocation proposal
            </Button>
            <span className="text-2xs text-ink-500">
              From the reviewed client objectives and this alternative&apos;s selected accounts: a proposed mix, a justified hold, or a question. {run.runAs === "test_provider" ? "Here a scripted test provider answers, not a model." : ""}
            </span>
          </div>
        )}
        {/* #119 on the hosted site: until the visitor's own analysis is ready, the action is shown but can't run.
            The scripted example never prepares an allocation proposal, so it is never offered as one. */}
        {run && run.runAs === "scripted_example" && mode?.mode === "hosted" && !hostedPage && (
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="secondary" disabled iconLeft={<LayoutGrid className="h-4 w-4" />} data-testid="prepare-allocation">
              Prepare allocation proposal
            </Button>
            <span className="text-2xs text-ink-500" data-testid="prepare-allocation-unavailable">{hostedAllocationNote(mode.hosted)}</span>
          </div>
        )}
        <div className="flex flex-wrap gap-2" aria-label="Suggested questions">
          {SUGGESTIONS.map((s) => (
            // A suggestion fills in the question; it never runs by itself.
            <Button key={s} size="sm" variant="ghost" onClick={() => setQuestion(s)} disabled={loading}>
              {s}
            </Button>
          ))}
        </div>
      </div>
      )}

      {error && (
        <div role="alert" className="flex items-start gap-2 rounded-md border border-negative-500/30 bg-negative-50 px-4 py-3 text-sm text-negative-600">
          <CircleAlert className="h-4 w-4 mt-0.5 shrink-0" />
          {error}
        </div>
      )}

      {loading && <p role="status" className="text-sm text-ink-500">Working through the engines… live answers can take up to a minute. Cancel stops the request; nothing is added.</p>}

      {!result && note && (
        <p role="status" className="text-[13px] text-ink-700" data-testid="copilot-accept-note">
          {note.text}
        </p>
      )}

      {result && (
        <div className="space-y-3">
          {fromShare && <ClaudeWorkNote />}
          {result.allocation ? (
            <div id="allocation-review" tabIndex={-1} aria-label="Proposal to review" className="scroll-mt-4 outline-none space-y-2" data-testid="allocation-review">
            {fromShare && provenance && (
              <p className="text-[13px] text-ink-700 rounded-md bg-slatey-50 px-3 py-2" data-testid="draft-provenance">
                {provenance}
              </p>
            )}
            <AllocationProposal
              work={fromShare ? facts.claudeWork : null}
              result={result as CopilotResult & { allocation: AllocationRunView }}
              stale={stale}
              existing={existing}
              addedHere={addedHere}
              onAdd={(ids) => addSelected(new Set(ids))}
              onDiscard={() => {
                if (fromShare) discardedShares.current.add(fromShare);
                resultFrom.current = null;
                setResult(null);
                setNote({ tone: "info", text: "Discarded — nothing added." });
              }}
              note={note}
              answers={{
                // Task 6: the card answers, checks and shares through the share the question came from.
                share: cardShare,
                onPrepareAgain: !fromShare && run && run.runAs !== "scripted_example" ? () => ask(ALLOCATION_QUESTION, run.runAs, "allocation_proposal") : undefined,
              }}
            />
            </div>
          ) : result.task === "allocation_proposal" ? (
            <div role="alert" className="rounded-md bg-warning-50 ring-1 ring-inset ring-warning-500/40 px-3 py-2 text-[13px] text-ink-800" data-testid="allocation-missing">
              No allocation decision was returned, so nothing can be added. The answer below says what happened; prepare it again or ask a question.
            </div>
          ) : null}
          {!result.allocation && result.drafts.length > 0 && (
            <DraftPreview
              result={result}
              stale={stale}
              selected={selected}
              existing={existing}
              addedHere={addedHere}
              onReveal={onReveal}
              onToggle={(id) =>
                setSelected((s) => {
                  const n = new Set(s);
                  if (n.has(id)) n.delete(id);
                  else n.add(id);
                  return n;
                })
              }
              onAdd={() => addSelected()}
              onDiscard={() => {
                if (fromShare) discardedShares.current.add(fromShare);
                resultFrom.current = null;
                setResult(null);
                setNote({ tone: "info", text: "Discarded — nothing added." });
              }}
              note={note}
            />
          )}

          <Card>
            <CardHeader className="flex flex-wrap items-center gap-2">
              <Bot className="h-4 w-4 text-navy-700" />
              <CardTitle>Answer</CardTitle>
              <Badge tone={result.status === "completed" ? "positive" : "warning"} data-testid="copilot-status">
                {STATUS_LABEL[result.status]}
              </Badge>
            </CardHeader>
            <CardBody className="space-y-3">
              {asked && (
                <p className="text-[13px] text-ink-600" data-testid="copilot-answered-question">
                  <span className="text-ink-500">Question: </span>
                  {asked}
                </p>
              )}
              {!result.task && answeredQuestionNote(asked, question) && (
                <p role="note" className="rounded bg-slatey-50 ring-1 ring-inset ring-ink-100 px-2 py-1 text-[13px] text-ink-800" data-testid="copilot-question-changed">
                  {answeredQuestionNote(asked, question)}
                </p>
              )}
              <AnswerOrigin result={result} />
              <MiniMarkdown text={result.answer} />
              <FigureStatus figures={result.figures} />
              {result.forbiddenAttempts > 0 && (
                <p className="text-[13px] text-ink-700">
                  Refused {result.forbiddenAttempts} attempt{result.forbiddenAttempts === 1 ? "" : "s"} to approve, finalize, share or execute: Stratovell AI has no such authority.
                </p>
              )}
              <RunDetails result={result} />
            </CardBody>
          </Card>
        </div>
      )}
    </div>
  );
}

function ShareNotice({ share, shareId, stale, onSwitch, onUpdate, onCheckAgain }: { share: ShareState; shareId: string; stale: boolean; onSwitch: (id: string) => void; onUpdate: () => void; onCheckAgain: () => void }) {
  const back = `/engagement/proposal?share=${encodeURIComponent(shareId)}`;
  const link = "font-medium text-navy-700 underline underline-offset-2";
  const body =
    share.state === "loading" ? (
      "Opening the proposal you chose…"
    ) : share.state === "gone" ? (
      <>
        This share was stopped, has expired, or wasn&apos;t made from this browser, so nothing was loaded. Your active shares are listed under Claude connection below.
      </>
    ) : share.state === "unchecked" ? (
      <>
        Stratovell couldn&apos;t load what Claude returned for this share. That doesn&apos;t mean sharing stopped; what this page shows is unchanged.{" "}
        <button type="button" onClick={onCheckAgain} className={link} data-testid="share-lookup-again">
          Check again
        </button>
      </>
    ) : share.state === "stopped" ? (
      <>
        You stopped sharing this proposal with Claude. Claude can&apos;t read this engagement, and its draft was cleared from this page. Recommendations you added and versions you approved are unchanged. To work with Claude again, share again; the Claude conversation will need to sign in first.
      </>
    ) : share.state === "waiting" ? (
      <>
        No proposal has come back from Claude for this share yet. In your Claude conversation, ask: <em data-testid="share-continue-prompt">&ldquo;{CONTINUE_PROMPT}&rdquo;</em> This page checks again when you return to it.
      </>
    ) : share.state === "unmatched" ? (
      <>
        This proposal refers to accounts, holdings or actions that are no longer in this engagement, so it can&apos;t be matched and nothing was loaded.{" "}
        <button type="button" onClick={onUpdate} className={link} data-testid="share-update-link">
          Share the engagement with Claude again
        </button>
        .
      </>
    ) : share.state === "in_sample" ? (
      <>
        This proposal was prepared from the fictional sample.{" "}
        <Link href={`/sample/open?next=${encodeURIComponent(back)}`} className={link} data-testid="share-open-sample">
          Open the sample to review it
        </Link>
        ; your own engagement stays saved, untouched.
      </>
    ) : share.state === "outside_sample" ? (
      <>
        This proposal was prepared from your own engagement, not the sample. <Link href="/sample/return" className={link}>Leave the sample</Link>, then open this link again.
      </>
    ) : share.state === "other_engagement" ? (
      <>
        This proposal is for a client who isn&apos;t in this browser (the engagement may have been deleted, or the share was made in another browser), so nothing was loaded. <Link href="/clients" className={link}>Open your clients</Link>
      </>
    ) : share.state === "other_alternative" ? (
      share.exists ? (
        <>
          This proposal is for another alternative of this engagement.{" "}
          <button type="button" className={link} onClick={() => onSwitch(share.alternativeId)} data-testid="share-switch-alternative">
            Switch to that alternative
          </button>{" "}
          to review it.
        </>
      ) : (
        "This proposal is for an alternative that is no longer in this engagement, so nothing was loaded."
      )
    ) : stale ? (
      <>
        This engagement changed after you shared it (for example, you answered Claude&apos;s question), so this proposal can&apos;t be added.{" "}
        <button type="button" onClick={onUpdate} className={link} data-testid="share-update-link">
          Review and share the update with Claude
        </button>
        , then ask Claude to continue in the same conversation.
      </>
    ) : (
      "The proposal returned through Use in Claude for this engagement. Review it below; nothing is added or approved until you choose."
    );
  const quiet = share.state === "ok" && !stale;
  return (
    <p
      role="status"
      className={cn("rounded-md px-3 py-2 text-[13px]", quiet ? "bg-slatey-50 text-ink-700" : "bg-gold-50 text-ink-800 ring-1 ring-inset ring-gold-200")}
      data-testid="share-status"
      data-state={share.state === "ok" && stale ? "stale" : share.state}
    >
      {body}
    </p>
  );
}

// Who wrote this answer, from the run itself: only a live Anthropic run is Claude's.
function AnswerOrigin({ result }: { result: CopilotResult }) {
  const claude = result.mode === "live" && result.provider?.name === "anthropic";
  // #123: returned through Use in Claude: the source is the connector; the model can't be verified.
  const connector = result.provider?.name === "connector";
  const text = claude
    ? `Claude's analysis (${result.provider!.actualModels.join(", ") || result.provider!.requestedModel}), checked against Stratovell's engine results. Recommendations stay drafts until you review and approve them.`
    : connector
      ? "Returned via connector · model unverified: from a conversation connected through Use in Claude, checked against Stratovell's engine results. Stratovell can't verify which model wrote it. Recommendations stay drafts until you review and approve them."
      : result.provider?.name === "test_client"
        ? "Test client example (not Claude): returned through the connector by a scripted test client. No model wrote this."
        : result.mode === "demo"
      ? "Scripted example: a fixed script over the engine tools. It is not Claude's analysis of this client."
      : "Test provider example: a deterministic stand-in for a model. No model wrote this.";
  return (
    <p className={cn("text-[13px]", claude || connector ? "text-navy-700" : "rounded bg-gold-50 px-2 py-1 text-ink-800")} data-testid="copilot-answer-origin" data-origin={claude ? "claude" : connector ? "connector" : "example"}>
      {text}
    </p>
  );
}

// #109: in the desk's panel, where the brief itself doesn't fit, its status and a link to it.
function BriefLine() {
  const client = useAtlasStore((s) => s.client);
  const b = clientBrief(client);
  return (
    <p className="text-2xs text-ink-600" data-testid="client-brief-line">
      Client brief: <RequiredDiscoveryCount />
      {b.conflicts.length ? `, ${b.conflicts.length} possible conflict${b.conflicts.length === 1 ? "" : "s"}` : ""}.{" "}
      <Link href="/engagement/client/goals#client-brief" className="text-navy-700 underline underline-offset-2">
        Review the brief
      </Link>
    </p>
  );
}

// The technical trace, behind Details: tools run, evidence IDs, provider,
// usage and the input revision the answer is bound to.
/** Exported for tests. UI polish PR 4 (8e): a run that records no steps (a draft returned through a share) lists none. */
export function RunDetails({ result }: { result: CopilotResult }) {
  const steps = result.trace.length;
  return (
    <details className="rounded-md border border-ink-100 px-3 py-2 text-[13px]" data-testid="copilot-details">
      <summary className="cursor-pointer text-ink-700 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-navy-300 rounded">
        {steps > 0 ? `Details: what the agent did (${steps} step${steps === 1 ? "" : "s"})` : "Details"}
      </summary>
      {steps > 0 && (
        <ol className="mt-2 space-y-2">
          {result.trace.map((t, i) => (
            <li key={i} className="flex gap-2">
              <span className={t.ok ? "text-positive-600" : "text-negative-600"} aria-label={t.ok ? "succeeded" : "failed"}>
                {t.ok ? "✓" : "✕"}
              </span>
              <div className="min-w-0">
                <div className="text-ink-800">
                  {TOOL_LABELS[t.name] ?? t.name}
                  {t.evidenceId ? <span className="text-ink-500"> ({t.evidenceId})</span> : null}
                </div>
                <div className="text-2xs text-ink-500 wrap-break-word">{t.summary}</div>
              </div>
            </li>
          ))}
        </ol>
      )}
      <dl className={`${steps > 0 ? "mt-3" : "mt-2"} space-y-0.5 text-2xs text-ink-500`}>
        <div>
          Mode: {MODE_LABEL[result.mode]}
          {result.provider ? `; requested ${result.provider.requestedModel}, answered by ${result.provider.actualModels.join(", ") || "none"}${result.provider.fallbackUsed ? " (fallback)" : ""}` : ""}
        </div>
        {result.usage && (
          <div>
            {result.usage.requests} request{result.usage.requests === 1 ? "" : "s"}, {result.usage.inputTokens.toLocaleString()} input and {result.usage.outputTokens.toLocaleString()} output tokens
          </div>
        )}
        <div>
          Context: {result.context.alternativeName}, revision <code>{result.context.inputRevision}</code>
        </div>
      </dl>
      <p className="mt-2 text-2xs text-ink-500 leading-relaxed">Every figure should come from a deterministic Stratovell engine; the model plans and writes, it does not do the math.</p>
    </details>
  );
}

// What the figure check found: unsupported and unchecked figures are named,
// and "all matched" appears only when every figure matched a typed engine
// result (value, unit, currency and any written sign). #119 (re-review finding
// 3): a figure that only restates the proposal, or an amount someone asked for,
// is named as such and never counted as matched.
export function FigureStatus({ figures }: { figures: CopilotResult["figures"] }) {
  const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
  const stated = figures.clientStated ?? [];
  const proposal = figures.proposal ?? [];
  const requested = figures.requested ?? [];
  // UI polish PR 4 (O2): a figure restating the run's own trades (as Stratovell built and checked them) is supported.
  const trades = figures.trades ?? [];
  if (figures.matched + trades.length === figures.claims && figures.unsupported.length === 0 && figures.unchecked.length === 0 && stated.length === 0 && proposal.length === 0 && requested.length === 0) {
    return (
      <p className="text-2xs text-ink-500" data-testid="copilot-figures">
        {figures.claims === 0
          ? "No figures to check in this answer."
          : `${plural(figures.claims, "figure")} checked against this run's engine results by value, unit, currency and sign; all matched${trades.length > 0 ? " or restate this run's own trades" : ""}.`}
      </p>
    );
  }
  return (
    <div role="status" className="rounded-md bg-warning-50 ring-1 ring-inset ring-warning-500/40 px-3 py-2 text-[13px] text-ink-800 space-y-1" data-testid="copilot-figures">
      <div>
        {figures.matched} of {plural(figures.claims, "figure")} matched this run&apos;s engine results.
      </div>
      {figures.unsupported.length > 0 && (
        <div data-testid="copilot-figures-unsupported">
          Not supported by any engine result or this run&apos;s trades (value, unit, currency or sign), so not verified: {figures.unsupported.join(", ")}.
        </div>
      )}
      {trades.length > 0 && <div data-testid="copilot-figures-trades">Restate this run&apos;s own trades (amounts Stratovell built and checked): {trades.join(", ")}.</div>}
      {proposal.length > 0 && (
        <div data-testid="copilot-figures-proposal">
          Restate the proposal itself (a judgment, or a gap measured against it), not an engine result: {proposal.join(", ")}.
        </div>
      )}
      {requested.length > 0 && (
        <div data-testid="copilot-figures-requested">
          Restate an amount requested in a simulation or proposal (a request, not a calculated value; it says nothing about what a holding is worth): {requested.join(", ")}.
        </div>
      )}
      {stated.length > 0 && (
        <div data-testid="copilot-figures-client-stated">
          Match an amount recorded in the client brief (a value match only, to the advisor&apos;s record of what the client said; not an engine result, and the checker doesn&apos;t verify what the sentence says about it): {stated.join(", ")}.
        </div>
      )}
      {figures.unchecked.length > 0 && (
        <div data-testid="copilot-figures-unchecked">
          Couldn&apos;t be checked (no unit, or a direction only the wording states): {figures.unchecked.join(", ")}.
        </div>
      )}
    </div>
  );
}

// The drafts as a preview: each draft's effect on the active alternative, from
// the shared desk evaluator over the current workspace. Nothing is added until
// the advisor adds it, and adding puts unapproved members only.
export function DraftPreview(props: {
  result: CopilotResult;
  stale: boolean;
  selected: Set<string>;
  existing: Set<string>;
  /** What this answer added in this session (history; see draftNow for where each is now). */
  addedHere: Set<string>;
  onToggle: (id: string) => void;
  onAdd: () => void;
  onDiscard: () => void;
  /** Inside the allocation desk: reveal the actions there. Without it, a link to the desk. */
  onReveal?: (ids: string[]) => void;
  note: { tone: "info" | "error"; text: string } | null;
}) {
  const { result, stale, selected, existing, addedHere } = props;
  const s = useAtlasStore();
  const ccy = s.client.proposalOutputCurrency;
  const preview = React.useMemo(() => {
    const holdings = normalizeHoldings(s.holdings, s.fxRates, ccy);
    const fx = { reportingCurrency: ccy, rates: s.fxRates };
    const picked = result.drafts.filter((d) => selected.has(d.id) && !s.recommendations.some((r) => r.id === d.id));
    const base = { holdings, accounts: s.accounts, fx, view: "draft" as const };
    const before = evaluateDesk({ ...base, recommendations: s.recommendations, draft: s.workingDraft });
    const after = evaluateDesk({
      ...base,
      recommendations: [...s.recommendations, ...picked],
      draft: { ...s.workingDraft, memberIds: [...s.workingDraft.memberIds, ...picked.map((d) => d.id)] },
    });
    // The same gate the store applies on adding: the selection together.
    const problems = picked.length ? candidateProblems({ holdings, accounts: s.accounts, recommendations: s.recommendations, draft: s.workingDraft, candidates: picked, fx }) : [];
    return { before, after, picked, problems };
  }, [s.holdings, s.fxRates, s.accounts, s.recommendations, s.workingDraft, ccy, result.drafts, selected]);
  const money = (n: number) => formatCurrency(n, ccy, { compact: true });
  const position = (d: Recommendation, which: "before" | "after") =>
    (which === "before" ? preview.before : preview.after).positions.find((p) => p.id === d.relatedHoldingId)?.proposed ?? null;
  const { phase, added, pending } = previewPhase(result.drafts, existing, stale, addedHere);
  // Where each added action is now: read from the workspace every render, never assumed.
  const now = new Map(added.map((id) => [id, draftNow(id, s)] as const));
  const current = added.length > 0 && added.every((id) => {
    const n = now.get(id)!;
    return n.kind === "in_draft" && !n.approved;
  });
  const inDraft = added.filter((id) => now.get(id)!.kind === "in_draft");
  const onRecord = added.filter((id) => now.get(id)!.kind !== "deleted");
  const many = result.drafts.length > 1;
  const canAdd = phase === "preview" && preview.picked.length > 0 && preview.problems.length === 0;
  const alt = result.context.alternativeName;

  return (
    <Card className={cn("border-l-4", phase === "added" && current ? "border-l-positive-500" : phase === "added" ? "border-l-navy-300" : "border-l-warning-500")}>
      <CardBody className="space-y-3" data-testid="copilot-drafts">
        <div role="status" data-testid="copilot-preview-state" data-phase={phase}>
          {phase === "added" ? (
            <div className="space-y-1" data-current={current}>
              <div className={cn("flex items-center gap-2 font-semibold", current ? "text-positive-600" : "text-navy-700")}>
                <CircleCheck className="h-4 w-4" />
                {current ? ADDED : ADDED_EARLIER}
              </div>
              <p className="text-[13px] text-ink-700">
                {current ? (
                  <>
                    {added.length} action{added.length === 1 ? "" : "s"} joined &ldquo;{alt}&rdquo;, unapproved and left out of the PDF.
                  </>
                ) : (
                  <>
                    {added.length === 1 ? "The action was" : `${added.length} actions were`} added to &ldquo;{alt}&rdquo; from this answer. Where {added.length === 1 ? "it is" : "each is"} now is shown below; nothing is added back or approved automatically.
                  </>
                )}
                {pending.length > 0 && ` ${pending.length} not added: the workspace changed, so ask again to add ${pending.length === 1 ? "it" : "them"}.`}
              </p>
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-[13px]">
                {onRecord.length > 0 && (
                  <Link href={reviewHref(onRecord)} className="font-medium text-navy-700 underline" data-testid="copilot-review-link">
                    Review and approve
                  </Link>
                )}
                {inDraft.length > 0 &&
                  (props.onReveal ? (
                    <button
                      type="button"
                      onClick={() => props.onReveal!(inDraft)}
                      className="rounded text-navy-700 underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-navy-300"
                      data-testid="copilot-reveal"
                    >
                      Show it on the allocation desk
                    </button>
                  ) : (
                    <Link href={deskHref(inDraft)} className="text-navy-700 underline">
                      See it in the allocation desk
                    </Link>
                  ))}
              </div>
            </div>
          ) : phase === "stale" ? (
            <div role="alert" className="flex items-start gap-2 text-[13px] text-ink-800">
              <CircleAlert className="h-4 w-4 mt-0.5 shrink-0 text-warning-600" />
              <span>
                <strong>{PREVIEW_ONLY}</strong> The workspace changed after this answer (or another alternative is active), so it can&apos;t be added. Ask again.
              </span>
            </div>
          ) : (
            <div className="space-y-0.5">
              <div className="flex items-center gap-2 font-semibold text-warning-600">
                <Eye className="h-4 w-4" />
                {PREVIEW_ONLY}
              </div>
              <p className="text-[13px] text-ink-700">
                {many ? "Choose which drafts to add to" : "Add this draft to"} &ldquo;{alt}&rdquo; to review it. Adding never approves anything.
              </p>
            </div>
          )}
        </div>

        {phase !== "added" && (
          <div className="flex flex-wrap gap-2">
            {phase === "preview" && (
              <Button size="sm" onClick={props.onAdd} disabled={!canAdd} iconLeft={<Check className="h-4 w-4" />}>
                {many ? `Add ${preview.picked.length} selected to working draft` : "Add to working draft"}
              </Button>
            )}
            <Button size="sm" variant="secondary" onClick={props.onDiscard} iconLeft={<X className="h-4 w-4" />}>
              Discard
            </Button>
          </div>
        )}

        {preview.problems.length > 0 && phase === "preview" && (
          <div role="alert" className="rounded-md bg-warning-50 ring-1 ring-inset ring-warning-500/40 px-3 py-2 text-[13px] text-ink-800" data-testid="copilot-accept-problems">
            This selection can&apos;t be added together: {preview.problems.join(" ")}
          </div>
        )}
        {props.note && (
          <p role={props.note.tone === "error" ? "alert" : "status"} className={cn("text-[13px]", props.note.tone === "error" ? "text-negative-600" : "text-ink-700")} data-testid="copilot-accept-note">
            {props.note.text}
          </p>
        )}

        <div className="space-y-2">
          {result.drafts.map((d) => {
            const isAdded = added.includes(d.id);
            const where = now.get(d.id);
            const b = position(d, "before");
            const a = position(d, "after");
            const label = `Include "${d.title}"`;
            return (
              <div key={d.id} className="rounded-md border border-ink-100 p-3">
                <div className="flex flex-wrap items-center gap-2">
                  {many && phase === "preview" && <input type="checkbox" aria-label={label} checked={selected.has(d.id)} onChange={() => props.onToggle(d.id)} />}
                  {where ? (
                    <Badge tone={where.kind === "in_draft" ? "positive" : where.kind === "rejected" || where.kind === "deleted" ? "negative" : "neutral"} data-testid="copilot-draft-now">
                      {draftNowLabel(where)}
                    </Badge>
                  ) : (
                    <Badge tone="warning">Preview</Badge>
                  )}
                  <Badge tone="navy">{d.type.replace(/_/g, " ")}</Badge>
                  <Badge tone="neutral">{d.priority} priority</Badge>
                  <Badge tone={originLabel(d).tone} title={originLabel(d).detail} data-testid="copilot-draft-origin">
                    {originLabel(d).label}
                  </Badge>
                </div>
                <h4 className="font-serif text-base text-ink-900 mt-1.5">{d.title}</h4>
                <p className="text-sm text-ink-600 mt-1 leading-relaxed">{d.rationale}</p>
                {d.relatedHoldingId && d.actionAmount != null && b != null && !isAdded && (
                  <p className="text-[13px] text-ink-700 mt-1">
                    Position in &ldquo;{s.workingDraft.name}&rdquo;: <span className="tabular">{money(b)}</span> →{" "}
                    {selected.has(d.id) && a != null ? <span className="tabular rounded bg-navy-50 px-1 font-medium text-navy-700">{money(a)}</span> : "not selected"}
                  </p>
                )}
              </div>
            );
          })}
        </div>
        {preview.picked.length > 0 && phase === "preview" && (
          <p className="text-[13px] text-ink-700">
            Scope after the selected drafts: <span className="tabular">{money(preview.before.totals.proposed)}</span> → <span className="tabular">{money(preview.after.totals.proposed)}</span>
          </p>
        )}
      </CardBody>
    </Card>
  );
}

