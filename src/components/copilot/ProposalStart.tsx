"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowRight, Copy, ExternalLink, LayoutGrid, LogOut, RotateCcw, Square } from "lucide-react";
import { Button } from "@/components/ui/Button";
import type { HostedInfo } from "@/server/hosted/hosted";
import { HostedKeyForm, HostedSessionStart, HostedSignInOptions, useHostedAction, usd } from "./HostedConnection";
import { CONNECT_NOTE, proposalStep, type AiWorkFacts, type ClaudeShareFacts } from "./proposalStep";
import { CLAUDE_CONNECTORS_URL, CLAUDE_NEW_CHAT_URL, claudePrompt, copyText, type ConnectorStatus } from "@/components/connector/useConnector";
import { StopSharingButton } from "@/components/connector/StopSharingDialog";
import { engagementShares } from "@/components/connector/shareState";
import { ClaudeConnection, addressCopyText, openClaudeConnectors, type AddressCopy } from "@/components/connector/ClaudeConnection";
import { Headline, ShareStatus } from "@/components/connector/ShareStatus";
import { shareStatus } from "@/components/connector/shareStatus";
import type { ShareView } from "@/server/connector/connector";
import { savePendingQuestion } from "./pendingQuestion";

// #123: Stratovell AI's first screen. The client, and one primary action that follows where the proposal stands: with
// Use in Claude, connect Claude → ask Claude → share an update → review → approve → issue the PDF → stop sharing; with an
// API key (under Other connection options), sign in → add the key → set a spending limit → prepare → review. Each step is
// done in place. The Claude connection (setup and this browser's shares, each with Stop sharing) stays on the page. The
// server's checks stay authoritative.

export interface ProposalStartProps {
  info: HostedInfo | null;
  onChanged: () => void;
  clientName: string;
  /** The client's discovery progress in one line (final polish P2: the required-question count). */
  briefLine: React.ReactNode;
  /** This tab is in the fictional sample. */
  inSample: boolean;
  /** The included accounts: counted on the card, named in the details. */
  scope: { count: number; total: number; text: string };
  /** The question in the box, kept through sign-in. */
  question: string;
  onPrepare: () => void;
  preparing: boolean;
  /** What this page's last result leads to: review the draft, answer its question, or approve what was added. */
  after: { review?: { onReview: () => void }; question?: { text: string; href: string; viaConnector?: boolean; answerHere?: boolean; answered?: boolean; onAnswer?: () => void }; added?: { pending: number; href: string } };
  /** The quiet fictional-sample link: run the labelled scripted example here, or open the sample first. */
  sample: { inPlace: boolean; onRun: () => void };
  /** Use in Claude on this site: its status, this browser's shares, and the share for the engagement open here. */
  claude: {
    status: ConnectorStatus | null;
    shares: ShareView[] | null;
    /** The latest status request failed: `shares` is the last confirmed list (null when none was ever confirmed). */
    failed?: boolean;
    refresh: () => void;
    current: ClaudeShareFacts | null;
    here: { clientId: string; alternativeId: string; sampleMode: boolean; drafts: { id: string; name: string }[] };
    /** The share whose control a link asked for (`?update=1`, Share the update elsewhere on the page): it is scrolled to. */
    updating: string | null;
    setUpdating: (id: string | null) => void;
    /** The share whose review link is open here: marked in the list, and the one Stop sharing and Share the update act on. */
    viewing: string | null;
    /** Called once the server confirms a share was stopped (the page clears that share's unadded draft). */
    onStopped: (id: string) => void;
  };
  /** Where the engagement's AI-prepared actions stand (approve, issue). */
  work: AiWorkFacts;
  /** The brief, analysis inputs and technical details, shown when expanded. */
  details: React.ReactNode;
}

/** "All 14 accounts included", "2 of 14 accounts included" or "No accounts included". */
export function includedAccounts(scope: { count: number; total: number }): string {
  const n = scope.count;
  if (n === 0) return "No accounts included";
  const acc = (k: number) => `${k} account${k === 1 ? "" : "s"}`;
  return n === scope.total ? `${n === 1 ? "1 account" : `All ${acc(n)}`} included` : `${n} of ${acc(scope.total)} included`;
}

/** Launch: the API-key path under Use in Claude, only where this site offers it and the advisor hasn't signed in. */
export function otherConnectionOffered(p: { connector: boolean; info: { available: boolean; user?: unknown } | null }): boolean {
  return p.connector && !!p.info?.available && !p.info.user;
}

export function ProposalStart(p: ProposalStartProps) {
  const action = useHostedAction(p.onChanged);
  const connector = p.claude.status;
  const available = !!connector?.available;
  const step = proposalStep(p.info, { review: !!p.after.review, question: p.after.question, added: p.after.added, connector: available, share: p.claude.current, work: p.work });
  const [connectOpen, setConnectOpen] = React.useState(false);
  const [otherOpen, setOtherOpen] = React.useState(false);
  const [setupOpen, setSetupOpen] = React.useState<boolean | null>(null);
  const [addressCopy, setAddressCopy] = React.useState<AddressCopy>("idle");
  const [tabOpened, setTabOpened] = React.useState(true);
  const [promptCopied, setPromptCopied] = React.useState(false);
  const info = p.info;
  const s = info?.session;
  const prompt = claudePrompt(p.question);
  // The connection steps open by themselves until something is shared from this browser.
  const nothingShared = p.claude.shares !== null && !p.claude.shares.some((x) => new Date(x.expiresAt).getTime() > Date.now());
  const stepsOpen = setupOpen ?? nothingShared;
  // Task 5: the share for the engagement open here, as the server listed it, for the one share control; and whether the
  // share this page was working with has ended (stopped, expired, or not this browser's).
  const [endedId, setEndedId] = React.useState<string | null>(null);
  const view = p.claude.current ? (p.claude.shares?.find((x) => x.id === p.claude.current!.id) ?? null) : null;
  // Codex's review of 58c81df, finding 3: only a confirmed answer ends a share here. A failed status request reads as
  // unchecked, never as stopped.
  const failed = !!p.claude.failed;
  const ended = !p.claude.current && (endedId != null || (!failed && p.claude.viewing != null && p.claude.shares != null && !p.claude.shares.some((x) => x.id === p.claude.viewing)));
  const unchecked = !p.claude.current && !ended && failed && (p.claude.viewing != null || p.claude.shares === null);

  function connect() {
    if (!info) return;
    savePendingQuestion(p.question);
    // GitHub alone: one click, straight to sign-in. Where the local test sign-in exists, show the choices in place.
    if (info.signIn.github && !info.signIn.dev) window.location.assign("/api/auth/github/start");
    else setConnectOpen(true);
  }

  // Review of #151: the stop step acts on every live connection to this engagement (the button pins them when its dialog
  // opens): one share, or Stop all when Claude reads the engagement through several.
  const engagement = engagementShares(p.claude.shares, { ...p.claude.here, inputRevision: "" });
  const linkClass = "inline-flex items-center justify-center gap-2 h-11 px-5 text-[15px] rounded-md font-medium bg-navy-900 text-white hover:bg-navy-800";
  // Task 6: while Claude's question card is on the page, its action is the only one; nothing here repeats it.
  const primary =
    step.key === "answer" && step.label === null ? null : step.key === "claude" ? (
      <Button
        size="lg"
        iconLeft={<ExternalLink className="h-4 w-4" />}
        onClick={() => {
          setSetupOpen(true);
          openClaudeConnectors(connector?.mcpUrl ?? "").then((r) => {
            setAddressCopy(r.copy);
            setTabOpened(r.opened);
          });
        }}
        data-testid="proposal-primary"
      >
        {ended ? "Reconnect Claude" : step.label}
      </Button>
    ) : step.key === "share" && view ? (
      <ShareStatus
        view={view}
        changed={!!p.claude.current?.changed}
        grantHours={connector?.grantHours ?? 24}
        firstPrompt={prompt}
        refresh={p.claude.refresh}
        focus={p.claude.updating === view.id}
        onFocused={() => p.claude.setUpdating(null)}
        onEnded={(id) => {
          setEndedId(id);
          p.claude.refresh();
        }}
        unchecked={failed}
      />
    ) : step.key === "stop_sharing" && engagement.length ? (
      <StopSharingButton
        shareId={engagement.length === 1 ? engagement[0].id : undefined}
        shareIds={engagement.length > 1 ? engagement.map((s) => s.id) : undefined}
        label={engagement.length > 1 ? `Stop all sharing with Claude (${engagement.length})` : (step.label ?? "Stop sharing with Claude")}
        size="lg"
        variant="primary"
        testId="proposal-primary"
        onStopped={(_, ids) => {
          ids.forEach((id) => p.claude.onStopped(id));
          p.claude.refresh();
        }}
      />
    ) : step.key === "connect" ? (
      <Button size="lg" onClick={connect} data-testid="proposal-primary">
        {step.label}
      </Button>
    ) : step.key === "prepare" || step.key === "busy" ? (
      <Button size="lg" onClick={p.onPrepare} loading={p.preparing || step.key === "busy"} disabled={step.key === "busy"} iconLeft={<LayoutGrid className="h-4 w-4" />} data-testid="proposal-primary">
        {p.preparing ? "Preparing…" : step.label}
      </Button>
    ) : step.key === "answer" && p.after.question?.onAnswer ? (
      <Button size="lg" onClick={p.after.question?.onAnswer} iconLeft={<ArrowRight className="h-4 w-4" />} data-testid="proposal-primary">
        {step.label}
      </Button>
    ) : step.key === "review" ? (
      <Button size="lg" onClick={p.after.review?.onReview} iconLeft={<ArrowRight className="h-4 w-4" />} data-testid="proposal-primary">
        {step.label}
      </Button>
    ) : step.key === "answer" || step.key === "approve" || step.key === "issue" ? (
      <Link
        href={(step.key === "answer" ? p.after.question?.href : step.key === "approve" ? (p.after.added?.href ?? step.href) : step.href) ?? "/engagement/proposal?step=review"}
        className={linkClass}
        data-testid="proposal-primary"
      >
        <ArrowRight className="h-4 w-4" aria-hidden />
        {step.label}
      </Link>
    ) : null;

  return (
    <section className="space-y-4" aria-labelledby="proposal-start-h" data-testid="proposal-start" data-step={step.key}>
      <div className="space-y-1">
        <h2 id="proposal-start-h" className="font-serif text-xl sm:text-2xl text-ink-900">
          Create a proposal with Claude
        </h2>
        <p className="text-[14px] text-ink-700" data-testid="proposal-client">
          <strong>{p.clientName || "An unnamed client"}</strong>
          {p.inSample ? " (fictional sample)" : ""} · {includedAccounts(p.scope)} · <span data-testid="proposal-brief">{p.briefLine}</span>
        </p>
      </div>

      <div className="space-y-2" data-testid="proposal-step">
        {(step.key === "key" || step.key === "limit") && (
          <h3 className="font-semibold text-ink-900" data-testid="proposal-step-title">
            {step.label}
          </h3>
        )}
        {step.key === "claude" && ended && <Headline status={shareStatus({ view: null, known: true, ended: true, sending: null, pending: null, failure: null, inputRevision: "", seenRevision: 0 })} />}
        {step.key === "claude" && unchecked && (
          <div className="space-y-2">
            <Headline status={shareStatus({ view: null, known: p.claude.viewing != null, ended: false, unchecked: true, sending: null, pending: null, failure: null, inputRevision: "", seenRevision: 0 })} />
            <Button size="sm" variant="secondary" onClick={p.claude.refresh} iconLeft={<RotateCcw className="h-4 w-4" />} data-testid="share-check-again">
              Check again
            </Button>
          </div>
        )}
        {primary}
        {step.key !== "share" && (
          <p className="text-[13px] text-ink-600" data-testid="proposal-step-note">
            {step.note}
          </p>
        )}
        {step.key === "claude" && addressCopy !== "idle" && (
          <p className="text-[13px] text-ink-700" role={addressCopy === "failed" ? "alert" : undefined} data-testid="proposal-address-copy" data-state={addressCopy}>
            {addressCopyText(addressCopy, tabOpened)}{" "}
            {!tabOpened && (
              <a href={CLAUDE_CONNECTORS_URL} target="_blank" rel="noopener" className="text-navy-700 underline underline-offset-2" data-testid="proposal-open-link">
                Open Claude&apos;s Connectors page
              </a>
            )}
          </p>
        )}
        {step.key === "connect" && connectOpen && info && <HostedSignInOptions info={info} action={action} githubLabel="Sign in with GitHub" before={() => savePendingQuestion(p.question)} />}
        {step.key === "key" && info && <HostedKeyForm info={info} action={action} />}
        {step.key === "limit" && info && <HostedSessionStart info={info} action={action} />}
        {(step.key === "prepare" || step.key === "busy") && info && s && (
          <p className="text-[12px] text-ink-600 rounded-md bg-slatey-50 px-3 py-2" data-testid="proposal-decision-summary">
            {info.provider === "fake"
              ? "The test provider answers on this server: no model, no API calls and no cost."
              : `Sends the reviewed client objectives and the holdings in scope to Anthropic with your API key, never your private discovery notes, names or original statements. Each request is reserved at an estimated ${usd(s.nextRequestUsd)}; this session has ${s.remaining.runs} ${s.remaining.runs === 1 ? "analysis" : "analyses"} and ${usd(s.remaining.usd)} left.`}{" "}
            Nothing is added or approved until you choose.
          </p>
        )}
        {action.error && (
          <p role="alert" className="text-[13px] text-negative-600" data-testid="proposal-error">
            {action.error}
          </p>
        )}
      </div>

      {available && connector && (
        <ClaudeConnection status={connector} shares={p.claude.shares} failed={failed} refresh={p.claude.refresh} here={p.claude.here} prompt={prompt} setupOpen={stepsOpen} onSetupToggle={setSetupOpen} viewing={p.claude.viewing} onStopped={p.claude.onStopped} controlled={view?.id ?? null} />
      )}

      {/* The API-key path: Claude inside Stratovell, with the advisor's own Anthropic key (GitHub sign-in). Where Use in
          Claude isn't available, it is the primary action itself. */}
      {otherConnectionOffered({ connector: available, info }) && (
        <details className="rounded-md ring-1 ring-inset ring-ink-100 px-3 py-2 text-[13px]" open={otherOpen} onToggle={(e) => setOtherOpen((e.currentTarget as HTMLDetailsElement).open)} data-testid="proposal-other-options">
          <summary className="cursor-pointer text-ink-700 font-medium">Other connection options</summary>
          <div className="mt-3 space-y-2">
            <p className="text-ink-700" data-testid="proposal-secondary">
              <strong>Your own Anthropic API key.</strong> {CONNECT_NOTE}
            </p>
            {!connectOpen && (
              <Button size="sm" variant="secondary" onClick={connect} data-testid="proposal-secondary-connect">
                Connect with an API key
              </Button>
            )}
            {connectOpen && info && <HostedSignInOptions info={info} action={action} githubLabel="Sign in with GitHub" before={() => savePendingQuestion(p.question)} />}
          </div>
        </details>
      )}

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px]">
        {/* Task 9 screen review: once Claude is connected to this engagement, the sample starts nothing here. */}
        {p.claude.current ? null : p.sample.inPlace ? (
          <button type="button" className="text-navy-700 underline underline-offset-2 hover:text-navy-900" onClick={p.sample.onRun} data-testid="proposal-sample">
            See a fictional sample answer (no sign-in)
          </button>
        ) : (
          <Link href="/sample/open?next=/engagement/proposal" className="text-navy-700 underline underline-offset-2 hover:text-navy-900" data-testid="proposal-sample">
            Try with a sample (no sign-in)
          </Link>
        )}
        {!available && connector && (
          <span className="text-ink-500" data-testid="proposal-use-in-claude">
            Use in Claude with your Claude plan: <Link href="/#claude" className="underline underline-offset-2">not available yet</Link>
          </span>
        )}
        {info?.user && (
          <span className="ml-auto inline-flex flex-wrap items-center gap-2 text-ink-500">
            Signed in as {info.user.login}
            {info.user.provider === "dev" ? " (local test sign-in)" : ""}
            {s?.status === "active" && (
              <Button size="sm" variant="ghost" iconLeft={<Square className="h-3.5 w-3.5" />} disabled={action.busy} onClick={() => action.act("/api/copilot/hosted/session", { action: "stop" })} data-testid="hosted-stop">
                Stop session
              </Button>
            )}
            <Button size="sm" variant="ghost" iconLeft={<LogOut className="h-3.5 w-3.5" />} disabled={action.busy} onClick={() => action.act("/api/auth/signout", {})} data-testid="hosted-signout">
              Sign out
            </Button>
          </span>
        )}
      </div>

      <details className="group rounded-md ring-1 ring-inset ring-ink-100 px-3 py-2 text-[13px]" data-testid="proposal-details">
        <summary className="cursor-pointer text-ink-700 font-medium">Accounts, client brief and technical details</summary>
        <div className="mt-3 space-y-3">
          <p className="text-ink-700" data-testid="proposal-accounts">
            <span className="text-ink-500">Included accounts: </span>
            {p.scope.text}
          </p>
          {p.details}
        </div>
      </details>
    </section>
  );
}
