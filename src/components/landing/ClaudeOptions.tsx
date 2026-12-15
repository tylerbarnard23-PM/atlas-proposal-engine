"use client";

import * as React from "react";
import { KeyRound } from "lucide-react";
import { useCopilotMode } from "@/components/copilot/copilotMode";

/** Launch: the Console API key option is described only where this site offers hosted analysis. */
export function inSiteKeyOffered(mode: { mode?: string; hosted?: { available?: boolean } | null } | null): boolean {
  return mode?.mode === "hosted" && !!mode.hosted?.available;
}

/** The landing page's ways to work with Claude: Use in Claude always, the in-app key option only where offered. */
export function ClaudeOptions({ card, connectorCard }: { card: string; connectorCard: React.ReactNode }) {
  const mode = useCopilotMode();
  const keyOffered = inSiteKeyOffered(mode);
  return (
    <div className={`grid gap-4 ${keyOffered ? "md:grid-cols-2" : "max-w-3xl"}`}>
      {keyOffered && (
        <article className={`${card} p-6 space-y-3`} data-testid="claude-in-site">
          <div className="flex items-center gap-2 text-navy-700">
            <KeyRound className="h-5 w-5" aria-hidden />
            <h3 className="font-semibold text-[16px] text-ink-900">In Stratovell, with your Claude Console API key</h3>
          </div>
          <p className="text-[14px] text-ink-600 leading-relaxed">
            Sign in with GitHub, connect your own Anthropic API key from the Claude Console, and start a session with your own spending limit. The analysis runs inside Stratovell and is billed to your Console account.
          </p>
        </article>
      )}
      {connectorCard}
    </div>
  );
}
