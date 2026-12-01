"use client";

import * as React from "react";
import Link from "next/link";
import { SAMPLE_MODE, STORAGE_KEY, useAtlasStore } from "@/store/useStore";
import { browserStorage } from "@/components/landing/useWorkspaceSummary";

// #123: "Start your own engagement" after leaving the sample. Reached by a full page load after the sample flag is
// cleared, so this tab's store saves to the advisor's own key. It starts a blank client only when nothing of the
// advisor's is saved in this browser; it never replaces a saved workspace.

export default function StartOwnPage() {
  const startNewClient = useAtlasStore((s) => s.startNewClient);
  const [state, setState] = React.useState<"checking" | "sample" | "saved" | "started">("checking");
  React.useEffect(() => {
    const storage = browserStorage();
    if (SAMPLE_MODE) return setState("sample");
    if (storage?.getItem(STORAGE_KEY) != null) return setState("saved");
    startNewClient();
    setState("started");
    window.location.replace("/client-profile");
  }, [startNewClient]);

  return (
    <main className="min-h-screen bg-canvas flex items-start justify-center px-4 py-16">
      <div className="w-full max-w-lg rounded-lg bg-paper ring-1 ring-ink-100 shadow-card p-6 space-y-4" data-testid="sample-start-own-page" data-state={state}>
        <h1 className="font-serif text-2xl text-ink-900">Your own engagement</h1>
        {state === "sample" ? (
          <p className="text-[14px] text-ink-700">
            This browser is still in the sample. <Link href="/sample/return" className="underline">Leave the sample</Link> first.
          </p>
        ) : state === "saved" ? (
          <p className="text-[14px] text-ink-700" data-testid="sample-start-own-saved">
            Your saved engagement is open in this browser, unchanged. <Link href="/dashboard" className="underline">Go to it</Link>; to begin another client, use <em>Start a new client</em> in Settings.
          </p>
        ) : (
          <p className="text-[14px] text-ink-600">Starting a blank client…</p>
        )}
      </div>
    </main>
  );
}
