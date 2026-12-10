"use client";

import * as React from "react";
import { CheckCircle2 } from "lucide-react";
import { shareChecks } from "@/prototype/engine";
import { shareChanged, useProto } from "@/prototype/store";
import Shell, { StageHead } from "./Shell";
import { Checks, ClaudePanel, Connection, QuestionCard, Share } from "./ProposalPrepare";
import Review from "./ProposalReview";
import { clock } from "./ui";

function Done({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-2 px-1 text-[14px]" style={{ color: "var(--pine)" }}>
      <CheckCircle2 size={16} aria-hidden />
      <span>{children}</span>
    </div>
  );
}

export default function ProposalStage() {
  const s = useProto();
  const hasProposal = !!s.proposal.strategy;
  const required = shareChecks(s.ws, { discrepancyOpen: s.discrepancy === "open" }).filter((c) => c.level === "required").length;
  const shared = s.share.revision > 0;
  return (
    <Shell stage="proposal">
      <StageHead
        title="Proposal"
        sub={hasProposal ? "Review what Claude proposed, change what you need, then approve." : "Share the engagement with Claude, answer its questions, then review its proposal here."}
      />
      {hasProposal ? (
        <div className="flex flex-col gap-5">
          <Review s={s} />
          <ClaudePanel s={s} />
        </div>
      ) : (
        <div className="flex flex-col gap-5">
          {s.claude.phase === "question" && s.claude.question && <QuestionCard key={s.claude.question.id} s={s} />}
          {shared && required === 0 ? <Done>Brief and portfolio complete</Done> : <Checks s={s} />}
          {s.connection.status === "connected" && shared ? <Done>Claude connected since {clock(s.connection.at)}</Done> : <Connection s={s} />}
          {s.claude.phase !== "question" && <Share s={s} />}
          {s.claude.phase === "question" && shareChanged(s) && !s.claude.question && <Share s={s} />}
          <ClaudePanel s={s} />
        </div>
      )}
    </Shell>
  );
}
