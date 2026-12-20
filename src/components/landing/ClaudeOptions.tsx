"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowRight, ChevronRight, KeyRound } from "lucide-react";
import { useCopilotMode } from "@/components/copilot/copilotMode";
import { useConnectorStatus } from "@/components/connector/useConnector";
import { connectorOn } from "./ConnectorCta";

/** Launch: the Console API key option is described only where this site offers hosted analysis. */
export function inSiteKeyOffered(mode: { mode?: string; hosted?: { available?: boolean } | null } | null): boolean {
  return mode?.mode === "hosted" && !!mode.hosted?.available;
}

/**
 * Final usability task 8b: where the landing page's one Claude call to action leads. Claude works on a client chosen in
 * Stratovell, so it opens the client list (which offers a statement, manual entry or the fictional sample to a new
 * visitor), never an engagement screen that would start on the seeded workspace.
 */
export const CLAUDE_CTA_HREF = "/clients";

/**
 * The landing page's ways to work with Claude. Final usability task 8b: one path leads, Use in Claude, with the one
 * Claude call to action; the in-app API key option is under "Other ways to connect", shown only where it was before
 * (hosted analysis available), with the same description and no call to action of its own. Review fix round 1: the call
 * to action appears only while Use in Claude is available (the badge's own condition, `connectorOn`), so it never sits
 * beside "Not available yet"; it is the section's lead action, in the secondary style, because the hero's Upload client
 * statements stays the page's primary action.
 */
export function ClaudeOptionsView({ card, connectorCard, keyOffered, connectorAvailable }: { card: string; connectorCard: React.ReactNode; keyOffered: boolean; connectorAvailable: boolean }) {
  return (
    <div className="max-w-3xl space-y-4">
      {connectorCard}
      {connectorAvailable && (
        <Link
          href={CLAUDE_CTA_HREF}
          data-claude-cta="lead"
          data-testid="claude-lead"
          className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md bg-paper px-5 text-[15px] font-semibold text-navy-900 ring-1 ring-inset ring-navy-200 shadow-card hover:bg-navy-50 hover:ring-navy-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-navy-700"
        >
          Choose a client to prepare with Claude
          <ArrowRight className="h-4 w-4" aria-hidden />
        </Link>
      )}
      {keyOffered && (
        <details className="group rounded-lg ring-1 ring-inset ring-ink-100 bg-paper" data-testid="claude-other-ways">
          <summary className="flex min-h-11 cursor-pointer list-none items-center gap-1.5 rounded-lg px-4 text-[14px] font-medium text-ink-700 hover:text-ink-900 [&::-webkit-details-marker]:hidden">
            <ChevronRight className="h-4 w-4 shrink-0 transition-transform group-open:rotate-90" aria-hidden />
            Other ways to connect
          </summary>
          <div className="px-4 pb-4">
            <article className={`${card} p-6 space-y-3`} data-testid="claude-in-site">
              <div className="flex items-center gap-2 text-navy-700">
                <KeyRound className="h-5 w-5" aria-hidden />
                <h3 className="font-semibold text-[16px] text-ink-900">In Stratovell, with your Claude Console API key</h3>
              </div>
              <p className="text-[14px] text-ink-600 leading-relaxed">
                Sign in with GitHub, connect your own Anthropic API key from the Claude Console, and start a session with your own spending limit. The analysis runs inside Stratovell and is billed to your Console account.
              </p>
            </article>
          </div>
        </details>
      )}
    </div>
  );
}

/** The landing page's ways to work with Claude, with the key option offered only where this site provides it. */
export function ClaudeOptions({ card, connectorCard }: { card: string; connectorCard: React.ReactNode }) {
  const mode = useCopilotMode();
  const connectorAvailable = connectorOn(useConnectorStatus());
  return <ClaudeOptionsView card={card} connectorCard={connectorCard} keyOffered={inSiteKeyOffered(mode)} connectorAvailable={connectorAvailable} />;
}
