"use client";

import * as React from "react";
import Link from "next/link";
import { ClientOnly } from "@/components/layout/ClientOnly";
import { SAMPLE_MODE, useAtlasStore } from "@/store/useStore";
import { copilotRequest } from "@/copilot/request";
import { CONNECTOR_NEVER_SHARED, connectorInputs, connectorPreview } from "@/copilot/connectorInputs";
import { ownerKey } from "@/components/connector/useConnector";

// #123: Use in Claude's consent page. Claude sends the advisor's browser here; the engagement lives in this browser,
// so this is where the advisor sees which app is asking, chooses the engagement (the one held here, or the fictional
// sample), previews the minimum inputs and explicitly shares them. Opening this page uploads nothing: only "Share with
// Claude" does, and the share is bound to this browser and this engagement and expires.

const AUTH_KEYS = ["response_type", "client_id", "redirect_uri", "state", "code_challenge", "code_challenge_method", "resource", "scope"] as const;
type Check = { client: { name: string; claude: boolean; returnHost: string }; grantHours: number } | { error: string };

const btn = "inline-flex items-center justify-center rounded-md px-4 h-10 text-[14px] font-medium focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-navy-300 disabled:opacity-60";

export default function AuthorizePage() {
  return (
    <ClientOnly fallback={<main className="min-h-screen bg-canvas p-8 text-ink-600">Loading…</main>}>
      <Consent />
    </ClientOnly>
  );
}

function Consent() {
  const state = useAtlasStore();
  const [params] = React.useState(() => {
    const q = new URLSearchParams(window.location.search);
    return Object.fromEntries(AUTH_KEYS.flatMap((k) => (q.has(k) ? [[k, q.get(k)!]] : []))) as Record<string, string>;
  });
  const [check, setCheck] = React.useState<Check | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  React.useEffect(() => {
    fetch(`/api/oauth/authorize?${new URLSearchParams(params)}`, { cache: "no-store" })
      .then((r) => r.json())
      .then(setCheck)
      .catch(() => setCheck({ error: "Stratovell couldn't check this connection request." }));
  }, [params]);

  const request = React.useMemo(() => copilotRequest(state, ""), [state]);
  const inputs = React.useMemo(() => connectorInputs(request.snapshot), [request]);
  const preview = connectorPreview(inputs);
  // Codex review of #124/#125: fictional only when this tab is in the sample, never judged by a client ID.
  const isSample = SAMPLE_MODE;
  const here = typeof window !== "undefined" ? window.location.pathname + window.location.search : "/oauth/authorize";

  async function decide(decision: "approve" | "deny") {
    setBusy(true);
    setError(null);
    try {
      const owner = decision === "approve" ? ownerKey(true) : null;
      if (decision === "approve" && !owner) throw new Error("This browser can't keep the key that ties the share to it (storage is blocked), so nothing was shared.");
      const res = await fetch("/api/oauth/authorize", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ ...params, decision, ...(decision === "approve" ? { owner_key: owner, inputs, engagement: request.context } : {}) }),
      });
      const data = (await res.json()) as { redirect?: string; error?: string };
      if (!res.ok || !data.redirect) throw new Error(data.error ?? "That didn't work. Nothing was shared.");
      window.location.assign(data.redirect);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <main className="min-h-screen bg-canvas flex items-start justify-center px-4 py-10">
      <div className="w-full max-w-2xl rounded-lg bg-paper ring-1 ring-ink-100 shadow-card p-6 space-y-5" data-testid="connector-consent">
        <div className="space-y-1">
          <p className="text-2xs uppercase tracking-widest text-gold-700 font-semibold">Stratovell · Use in Claude</p>
          <h1 className="font-serif text-2xl text-ink-900">Share an engagement with Claude</h1>
        </div>
        {!check ? (
          <p className="text-[14px] text-ink-600">Checking the connection request…</p>
        ) : "error" in check ? (
          <p role="alert" className="text-[14px] text-negative-600" data-testid="connector-consent-error">
            {check.error}
          </p>
        ) : (
          <>
            <p className="text-[14px] text-ink-700" data-testid="connector-consent-client">
              {check.client.claude ? (
                <>
                  <strong>Claude</strong> ({check.client.returnHost}) asks to work on one engagement from this browser, in your Claude conversation.
                </>
              ) : (
                <>
                  <strong>{check.client.name}</strong>, an app at <strong>{check.client.returnHost}</strong> that isn&apos;t Claude, asks to work on one engagement from this browser. Its drafts are labelled as test examples.
                </>
              )}
            </p>

            <p className="text-[13px] text-ink-600" data-testid="connector-own-request">
              Continue only if you just chose <strong>Connect</strong> for Stratovell in your own Claude account. If someone sent you this link, choose Don&apos;t share.
            </p>

            <section className="rounded-md ring-1 ring-inset ring-ink-100 bg-white p-4 space-y-2" data-testid="connector-engagement">
              <h2 className="text-[14px] font-semibold text-ink-900">Engagement</h2>
              <p className="text-[14px] text-ink-700">
                <strong>{isSample ? "The fictional sample household" : state.client.fullName || "An unnamed client"}</strong> · working draft &ldquo;{state.workingDraft.name}&rdquo; · {preview.scope}
              </p>
              {!isSample && (
                <p className="text-[13px] text-ink-600">
                  Want to try it with fictional data first? <Link href={`/sample/open?next=${encodeURIComponent(here)}`} className="underline" data-testid="connector-use-sample">Use the fictional sample instead</Link> (this engagement is set aside and comes back with Return).
                </p>
              )}
            </section>

            <section className="space-y-2" data-testid="connector-preview">
              <h2 className="text-[14px] font-semibold text-ink-900">What Claude will receive</h2>
              <ul className="text-[14px] text-ink-700 list-disc pl-5 space-y-1">
                <li>
                  The reviewed client brief: {preview.briefAnswers} answers, {preview.briefReviewed} reviewed (answers only; the client isn&apos;t named).
                </li>
                <li>
                  {preview.accounts.length} account{preview.accounts.length === 1 ? "" : "s"} in scope, as {preview.accounts.map((a) => `${a.label} (${a.type}, ${a.currency})`).join(", ") || "none"}.
                </li>
                <li>
                  {preview.holdings} holding{preview.holdings === 1 ? "" : "s"}: asset names, classes, values in their currencies, dates and the kind of source. Reporting currency {preview.reportingCurrency}.
                </li>
                <li>Exchange rates, and this working draft&apos;s scope, actions and targets.</li>
              </ul>
              <h3 className="text-[13px] font-semibold text-ink-900 pt-1">Never shared</h3>
              <p className="text-[13px] text-ink-700" data-testid="connector-never">
                {CONNECTOR_NEVER_SHARED.join("; ")}.
              </p>
              <p className="text-[13px] text-ink-600">
                The share lasts {check.grantHours} hours and is tied to this browser and this engagement. Stop it any time from Use in Claude in Stratovell. Claude&apos;s draft comes back here for your review; nothing is added, approved or issued without you.
              </p>
              <details className="text-[12px]">
                <summary className="cursor-pointer text-ink-700">Show the exact data</summary>
                <pre className="mt-2 max-h-64 overflow-auto rounded bg-slatey-50 p-2 text-[11px]" data-testid="connector-exact">
                  {JSON.stringify(inputs, null, 1)}
                </pre>
              </details>
            </section>

            <div className="flex flex-wrap gap-2">
              <button type="button" className={`${btn} bg-navy-900 text-white hover:bg-navy-800`} disabled={busy} onClick={() => decide("approve")} data-testid="connector-share">
                Share with {check.client.claude ? "Claude" : check.client.name}
              </button>
              <button type="button" className={`${btn} bg-white text-ink-900 ring-1 ring-inset ring-ink-200 hover:bg-slatey-50`} disabled={busy} onClick={() => decide("deny")} data-testid="connector-deny">
                Don&apos;t share
              </button>
            </div>
          </>
        )}
        {error && (
          <p role="alert" className="text-[14px] text-negative-600" data-testid="connector-consent-error">
            {error}
          </p>
        )}
      </div>
    </main>
  );
}
