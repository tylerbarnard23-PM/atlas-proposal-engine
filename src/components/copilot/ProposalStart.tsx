"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowRight, LayoutGrid, LogOut, Square } from "lucide-react";
import { Button } from "@/components/ui/Button";
import type { HostedInfo } from "@/server/hosted/hosted";
import { HostedKeyForm, HostedSessionStart, HostedSignInOptions, useHostedAction, usd } from "./HostedConnection";
import { CONNECT_NOTE, proposalStep } from "./proposalStep";
import { useConnectorStatus } from "@/components/connector/useConnector";
import { savePendingQuestion } from "./pendingQuestion";

// #123: the hosted Stratovell AI page's first screen. One card, one primary action that follows the advisor's state
// (connect → add the key → set a spending limit → prepare → review), with each setup step done in place. The client and
// its included accounts are shown once; the rest expands on request. The server's checks stay authoritative.

export interface ProposalStartProps {
  info: HostedInfo | null;
  onChanged: () => void;
  clientName: string;
  /** The included accounts: counted on the card, named in the details. */
  scope: { count: number; total: number; text: string };
  /** The question in the box, kept through sign-in. */
  question: string;
  onPrepare: () => void;
  preparing: boolean;
  /** What this page's last result leads to: review the draft, answer its question, or approve what was added. */
  after: { review?: { onReview: () => void }; question?: { text: string; href: string; viaConnector?: boolean }; added?: { pending: number; href: string } };
  /** The quiet fictional-sample link: run the labelled scripted example here, or open the sample first. */
  sample: { inPlace: boolean; onRun: () => void };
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

export function ProposalStart(p: ProposalStartProps) {
  const action = useHostedAction(p.onChanged);
  const connector = useConnectorStatus();
  const step = proposalStep(p.info, { review: !!p.after.review, question: p.after.question, added: p.after.added, connector: !!connector?.available });
  const [connectOpen, setConnectOpen] = React.useState(false);
  const info = p.info;
  const s = info?.session;

  function connect() {
    if (!info) return;
    savePendingQuestion(p.question);
    // GitHub alone: one click, straight to sign-in. Where the local test sign-in exists, show the choices in place.
    if (info.signIn.github && !info.signIn.dev) window.location.assign("/api/auth/github/start");
    else setConnectOpen(true);
  }

  const primary =
    step.key === "claude" ? (
      <Link
        // Codex re-review of #125: a typed question stays in this tab (sessionStorage), never in a URL or history.
        href="/use-in-claude"
        onClick={() => savePendingQuestion(p.question)}
        className="inline-flex items-center justify-center gap-2 h-11 px-5 text-[15px] rounded-md font-medium bg-navy-900 text-white hover:bg-navy-800"
        data-testid="proposal-primary"
      >
        {step.label}
      </Link>
    ) : step.key === "connect" ? (
      <Button size="lg" onClick={connect} data-testid="proposal-primary">
        {step.label}
      </Button>
    ) : step.key === "prepare" || step.key === "busy" ? (
      <Button size="lg" onClick={p.onPrepare} loading={p.preparing || step.key === "busy"} disabled={step.key === "busy"} iconLeft={<LayoutGrid className="h-4 w-4" />} data-testid="proposal-primary">
        {p.preparing ? "Preparing…" : step.label}
      </Button>
    ) : step.key === "review" ? (
      <Button size="lg" onClick={p.after.review?.onReview} iconLeft={<ArrowRight className="h-4 w-4" />} data-testid="proposal-primary">
        {step.label}
      </Button>
    ) : step.key === "answer" || step.key === "approve" ? (
      <Link
        href={(step.key === "answer" ? p.after.question?.href : p.after.added?.href) ?? "/recommendations"}
        className="inline-flex items-center justify-center gap-2 h-11 px-5 text-[15px] rounded-md font-medium bg-navy-900 text-white hover:bg-navy-800"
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
          <strong>{p.clientName || "An unnamed client"}</strong> · {includedAccounts(p.scope)}
        </p>
      </div>

      <div className="space-y-2" data-testid="proposal-step">
        {(step.key === "key" || step.key === "limit") && (
          <h3 className="font-semibold text-ink-900" data-testid="proposal-step-title">
            {step.label}
          </h3>
        )}
        {primary}
        <p className="text-[13px] text-ink-600" data-testid="proposal-step-note">
          {step.note}
        </p>
        {step.key === "claude" && info?.available && !connectOpen && (
          <p className="text-[13px] text-ink-600" data-testid="proposal-secondary">
            Prefer your own Anthropic API key?{" "}
            <button type="button" className="text-navy-700 underline underline-offset-2 hover:text-navy-900" onClick={connect} data-testid="proposal-secondary-connect">
              Connect with an API key
            </button>{" "}
            (GitHub sign-in; analyses billed to your Anthropic account).
          </p>
        )}
        {step.key === "claude" && connectOpen && info && (
          <>
            <p className="text-[13px] text-ink-600">{CONNECT_NOTE}</p>
            <HostedSignInOptions info={info} action={action} githubLabel="Sign in with GitHub" before={() => savePendingQuestion(p.question)} />
          </>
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

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px]">
        {p.sample.inPlace ? (
          <button type="button" className="text-navy-700 underline underline-offset-2 hover:text-navy-900" onClick={p.sample.onRun} data-testid="proposal-sample">
            See a fictional sample answer (no sign-in)
          </button>
        ) : (
          <Link href="/sample/open?next=/copilot" className="text-navy-700 underline underline-offset-2 hover:text-navy-900" data-testid="proposal-sample">
            Try a fictional sample (no sign-in)
          </Link>
        )}
        {step.key !== "claude" && (
          <span className="text-ink-500" data-testid="proposal-use-in-claude">
            {connector?.available ? (
              <>
                Or <Link href="/use-in-claude" onClick={() => savePendingQuestion(p.question)} className="underline underline-offset-2">continue in Claude</Link> with your Claude plan
              </>
            ) : (
              <>
                Use in Claude with your Claude plan: <Link href="/#claude" className="underline underline-offset-2">not available yet</Link>
              </>
            )}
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
