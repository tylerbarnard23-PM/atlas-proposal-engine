"use client";

import * as React from "react";
import Link from "next/link";
import { SAMPLE_MODE, startOwnEngagement, type StartOwnOutcome } from "@/store/useStore";
import { startOwnNext } from "@/engines/sampleSession";

// #123: "Start your own engagement" after leaving the sample. Reached by a full page load after the sample flag is
// cleared, so this tab's store saves to the advisor's own key. Whether the advisor has saved work is decided from what
// the key held when the tab loaded (WORKSPACE_SAVED_AT_LOAD), before the store's hydration saves its seeded state (Codex
// re-review of #124): a first-time visitor gets a blank client; a returning advisor's saved work is never replaced.

// #127, the review of d18b736: saves wait for the workspace's lock, so Client Profile opens only once the blank client is
// saved. If another tab's save wins, or the browser refuses the write, the advisor stays here and is told why; the saved
// engagement is kept.

type PageState = "checking" | "sample" | "saved" | "saving" | Exclude<StartOwnOutcome, { ok: true } | { why: "saved" }>;

export default function StartOwnPage() {
  const [state, setState] = React.useState<PageState>("checking");
  const started = React.useRef(false);
  React.useEffect(() => {
    if (SAMPLE_MODE) return setState("sample");
    if (started.current) return; // React may run this effect twice in development; start one client
    started.current = true;
    setState("saving");
    void startOwnEngagement().then(
      (r) => {
        if (r.ok) return window.location.replace(startOwnNext(window.location.search));
        setState(r.why === "saved" ? "saved" : r);
      },
      // Never left on "Saving…": anything unexpected is reported like a failed save.
      (err: unknown) => setState({ ok: false, why: "failed", error: err instanceof Error ? err.message : String(err) })
    );
  }, []);
  const kind = typeof state === "string" ? state : "problem";

  return (
    <main className="min-h-screen bg-canvas flex items-start justify-center px-4 py-16">
      <div className="w-full max-w-lg rounded-lg bg-paper ring-1 ring-ink-100 shadow-card p-6 space-y-4" data-testid="sample-start-own-page" data-state={typeof state === "string" ? state : state.why}>
        <h1 className="font-serif text-2xl text-ink-900">Your own engagement</h1>
        {state === "sample" ? (
          <p className="text-[14px] text-ink-700">
            This browser is still in the sample. <Link href="/sample/return" className="underline">Leave the sample</Link> first.
          </p>
        ) : state === "saved" ? (
          <p className="text-[14px] text-ink-700" data-testid="sample-start-own-saved">
            Your saved engagement is open in this browser, unchanged. <Link href="/dashboard" className="underline">Go to it</Link>; to begin another client, use <em>Start a new client</em> in Settings.
          </p>
        ) : typeof state !== "string" ? (
          <div role="alert" className="space-y-3 text-[14px] text-ink-700" data-testid="sample-start-own-problem">
            <p>{problemText(state)}</p>
            <p>
              {/* A full page load, so the page shows exactly the engagement that is saved. */}
              <a href="/dashboard" className="underline">
                Open the saved engagement
              </a>
              {state.why === "newer" ? null : (
                <>
                  ; to begin another client, use <em>Start a new client</em> in Settings.
                </>
              )}
            </p>
          </div>
        ) : (
          <p className="text-[14px] text-ink-600" role="status">
            {kind === "saving" ? "Saving the blank client… the next step opens once it is saved." : "Starting a blank client…"}
          </p>
        )}
      </div>
    </main>
  );
}

function problemText(p: Exclude<PageState, string>): string {
  switch (p.why) {
    case "refused":
    case "dropped":
      return "Another Stratovell tab saved an engagement while the blank client was being saved, so the blank client wasn't saved and that engagement was kept. This tab now shows it.";
    case "newer":
      return "A newer version of Stratovell saved this workspace in another tab, so nothing was saved here. Reload this tab to keep working.";
    default:
      return `The browser couldn't save the blank client (${p.error ?? "unknown error"}), so Client Profile wasn't opened. Your saved engagement, if any, is as it was.`;
  }
}
