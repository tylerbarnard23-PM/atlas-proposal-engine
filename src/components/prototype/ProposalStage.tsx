"use client";

import * as React from "react";
import { CheckCircle2 } from "lucide-react";
import { QUESTIONS } from "@/engines/clientDiscovery";
import { briefText, shareChecks, staleChanges } from "@/prototype/engine";
import { continueAt } from "@/prototype/derive";
import { latestVersion, proposalStale, questionState, shareChanged, useProto, type Proto } from "@/prototype/store";
import Shell, { StageHead } from "./Shell";
import { Checks, ClaudePanel, Connection, ContinueInClaude, QuestionCard, RequiredFixes, Share, ShareStatus } from "./ProposalPrepare";
import Review from "./ProposalReview";
import Timeline from "./Timeline";
import { Btn, clock, Pill, StatusLine } from "./ui";

function Done({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-2 px-1 text-[14px]" style={{ color: "var(--pine)" }}>
      <CheckCircle2 size={16} aria-hidden />
      <span>{children}</span>
    </div>
  );
}

/**
 * Finding 3: the approved proposal's facts changed (the shared readiness check says so). The earlier approved version
 * stays as it was; the current proposal needs Claude's revision or the advisor's re-review, then a fresh approval.
 */
function Changed({ s }: { s: Proto }) {
  const [reviewing, setReviewing] = React.useState(false);
  const [note, setNote] = React.useState("");
  const before = s.proposal.approvedBrief ?? {};
  const now = briefText(s.ws);
  const diffs = QUESTIONS.filter((q) => (before[q.id] ?? null) !== (now[q.id] ?? null));
  const v = latestVersion(s);
  const required = shareChecks(s.ws, { discrepancyOpen: s.discrepancy === "open" }).filter((c) => c.level === "required");
  // One state, one action: fix what's missing, continue in Claude, share the change, or (after a refusal) re-review.
  const toShare = s.share.status !== "saved" || shareChanged(s);
  const unread = continueAt(s) === "changed" || (s.claude.phase === "reading" && !toShare);
  const refused = s.claude.refused && s.claude.refused.revision === s.share.revision ? s.claude.refused : null;
  // Claude asked about the change: its card, above, carries the one action until it is answered.
  const asked = questionState(s) != null;
  const canReReview = required.length === 0 && !unread && !asked;
  return (
    <section id="changed" className="panel scroll-mt-6 arrive" style={{ borderColor: "#ecd9ae" }} aria-labelledby="changed-h" data-testid="changed">
      <div className="px-6 pt-5">
        <Pill tone="warn">Changed since approval</Pill>
        <h2 id="changed-h" className="display mt-3 text-[24px] leading-snug">
          The facts behind the approved proposal changed
        </h2>
        {diffs.length > 0 ? (
          <ul className="mt-3 flex flex-col gap-1.5 text-[14.5px]">
            {diffs.map((q) => (
              <li key={q.id} data-testid={`changed-${q.id}`}>
                <span className="font-semibold">{q.label}:</span> <span className="muted line-through">{before[q.id] ?? "Not recorded"}</span> <span aria-hidden>to</span> <span>{now[q.id] ?? "Not recorded"}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-2 text-[14.5px]">{staleChanges(s.ws, new Date())}</p>
        )}
        <p className="mt-3 text-[14px] muted">
          It can&rsquo;t be delivered until it is reviewed and approved again.{v ? ` Version ${v.n} stays exactly as approved and can still be reprinted.` : ""}
        </p>
      </div>
      <div className="px-6 pb-5 pt-4">
        {asked ? (
          <StatusLine tone="info">Claude asked a question about this change. Answer it above; the proposal is revised after that.</StatusLine>
        ) : required.length > 0 ? (
          <RequiredFixes s={s} checks={required} lead="Before Claude can revise the proposal" />
        ) : s.connection.status !== "connected" ? (
          <Connection s={s} />
        ) : unread ? (
          <ContinueInClaude s={s} />
        ) : toShare ? (
          <div className="flex flex-wrap items-center gap-3">
            <Btn size="lg" loading={s.share.status === "sending"} onClick={() => void s.sendShare("the changed facts")} data-testid="share-change">
              {s.share.status === "failed" ? "Share the change again" : "Share the change with Claude"}
            </Btn>
            <button className="btn btn-quiet" onClick={() => setReviewing((x) => !x)} aria-expanded={reviewing} data-testid="rereview-open">
              Keep the proposal and re-review it
            </button>
          </div>
        ) : (
          <div className="flex flex-col items-start gap-3">
            <StatusLine tone={refused ? "err" : "info"}>
              {refused ? `Stratovell refused Claude's revision for update ${s.share.revision}: ${refused.error}` : `Claude has update ${s.share.revision}.`} Change the engagement and share it, or keep the proposal and re-review it.
            </StatusLine>
            <button className="btn btn-quiet" onClick={() => setReviewing((x) => !x)} aria-expanded={reviewing} data-testid="rereview-open">
              Keep the proposal and re-review it
            </button>
          </div>
        )}
        {(s.share.status === "failed" || s.share.status === "sending") && required.length === 0 && !asked && (
          <div className="mt-3">
            <ShareStatus s={s} />
          </div>
        )}
        {reviewing && canReReview && (
          <div className="mt-4 flex flex-col gap-2">
            <label className="field">
              <span className="label">What you reviewed</span>
              <textarea className="input min-h-[72px] py-2" value={note} onChange={(e) => setNote(e.target.value)} placeholder="For example: confirmed the cash held covers the larger withdrawal" data-testid="rereview-note" />
            </label>
            <Btn variant="secondary" className="self-start" disabled={!note.trim()} onClick={() => s.reReview(note) && setReviewing(false)} data-testid="rereview-save">
              Record re-review
            </Btn>
          </div>
        )}
      </div>
    </section>
  );
}

export default function ProposalStage() {
  const s = useProto();
  const hasProposal = !!s.proposal.strategy;
  const required = shareChecks(s.ws, { discrepancyOpen: s.discrepancy === "open" }).filter((c) => c.level === "required").length;
  const shared = s.share.revision > 0;
  const q = questionState(s);
  const stale = proposalStale(s);
  return (
    <Shell stage="proposal">
      <StageHead
        title="Proposal"
        sub={hasProposal ? "Review what Claude proposed, change what you need, then approve." : "Share the engagement with Claude, answer its questions, then review its proposal here."}
      />
      {hasProposal ? (
        <div className="flex flex-col gap-5">
          {q && <QuestionCard key={s.claude.question!.id} s={s} />}
          {stale && <Changed s={s} />}
          <Review s={s} />
          <ClaudePanel s={s} />
        </div>
      ) : (
        <div className="flex flex-col gap-5">
          {q && <QuestionCard key={s.claude.question!.id} s={s} />}
                    {/* An open or changed answer's card checks it and carries the one action; the list and Share panel return after. */}
          {q === "open" || q === "answer_changed" ? null : shared && required === 0 ? <Done>Brief and portfolio complete</Done> : <Checks s={s} />}
          {s.connection.status === "connected" && shared ? <Done>Claude connected since {clock(s.connection.at)}</Done> : <Connection s={s} />}
          {q !== "open" && q !== "answer_changed" && <Share s={s} />}
          <ClaudePanel s={s} />
        </div>
      )}
      <details className="panel panel-pad mt-5 lg:hidden">
        <summary className="cursor-pointer text-[14px] font-semibold">Sharing timeline</summary>
        <div className="mt-3">
          <Timeline s={s} />
        </div>
      </details>
    </Shell>
  );
}
