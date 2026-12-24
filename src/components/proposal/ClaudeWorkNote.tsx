"use client";

import * as React from "react";
import { Badge } from "@/components/ui/Badge";
import { useNextAction } from "@/hooks/useNextAction";
import { claudeWorkLine, type ClaudeWork } from "@/engines/proposalStatus";
import { cn } from "@/utils/cn";

// FINAL_UI_UX_POLISH_PLAN.md 8b: Claude's work in one of four words, the same on the draft card, Recommendations and the
// share status. It reads the proposal facts every surface shares (useNextAction); it decides nothing and gates nothing.

const TONE: Record<ClaudeWork, "gold" | "warning" | "navy"> = {
  "Draft returned": "gold",
  Revised: "gold",
  "Out of date": "warning",
  "Update shared": "navy",
};

/** The label with its sentence, or the label alone (`compact`, beside the share status's own headline). */
export function ClaudeWorkNote({ compact = false, className }: { compact?: boolean; className?: string }) {
  const work = useNextAction().proposal.claudeWork ?? null;
  if (!work) return null;
  const line = claudeWorkLine(work);
  return (
    <p className={cn("flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-ink-700", className)} data-testid="claude-work" data-work={work}>
      <span className="text-ink-500">Claude:</span>
      <Badge tone={TONE[work]} title={compact ? line : undefined}>
        {work}
      </Badge>
      {!compact && <span>{line}</span>}
    </p>
  );
}
