"use client";

import * as React from "react";
import { useAtlasStore, SAMPLE_MODE } from "@/store/useStore";
import { copilotRequest } from "@/copilot/request";
import { CONNECTOR_NEVER_SHARED, connectorShare, connectorPreview, type ConnectorInputs, type ConnectorPreview } from "@/copilot/connectorInputs";
import { newShareSalt, shareEngagement, type ShareEngagement } from "@/copilot/connectorMask";

// #123: what a share uploads, built in the browser from the engagement open here, and the consent preview of exactly
// that. Used by the first Share (the consent page Claude opens) and by "Share the update with Claude" (Codex's
// re-review of #125, finding 3), so both show the same thing and send the same thing.

export interface ShareBuild {
  inputs: ConnectorInputs;
  engagement: ShareEngagement;
  preview: ConnectorPreview;
  /** The request body fields every share carries. */
  body: { inputs: ConnectorInputs; engagement: ShareEngagement; from_sample: boolean; share_salt: string };
}

/** The share of this engagement, with this salt (a new one when none is given). */
export function useShareBuild(salt?: string | null): ShareBuild {
  const state = useAtlasStore();
  const [fresh] = React.useState(newShareSalt);
  const s = salt ?? fresh;
  return React.useMemo(() => {
    const request = copilotRequest(state, "");
    const { inputs } = connectorShare(request.snapshot, { salt: s });
    const engagement = shareEngagement(request.context, s, SAMPLE_MODE);
    return { inputs, engagement, preview: connectorPreview(inputs), body: { inputs, engagement, from_sample: SAMPLE_MODE, share_salt: s } };
  }, [state, s]);
}

export function SharePreview({ build, recipient, grantHours }: { build: ShareBuild; recipient: string; grantHours: number }) {
  const { preview, inputs, engagement } = build;
  return (
    <section className="space-y-2" data-testid="connector-preview">
      <h2 className="text-[14px] font-semibold text-ink-900">What {recipient} will receive</h2>
      <ul className="text-[14px] text-ink-700 list-disc pl-5 space-y-1">
        <li data-testid="connector-preview-brief">
          The reviewed client brief: {preview.briefShared} reviewed answer{preview.briefShared === 1 ? "" : "s"}. The client isn&apos;t named.
          {preview.briefWithheld.length > 0 && (
            <>
              {" "}
              <strong>Not shared until reviewed:</strong> {preview.briefWithheld.join(", ")} (shown to {recipient} as unknown).
            </>
          )}
        </li>
        <li data-testid="connector-preview-accounts">
          Only the accounts in this proposal&apos;s scope: {preview.accounts.map((a) => `${a.label} (${a.type}, ${a.currency})`).join(", ") || "none"}.
        </li>
        <li>
          {preview.holdings} holding{preview.holdings === 1 ? "" : "s"} in them, as &ldquo;Holding 1&rdquo;, &ldquo;Holding 2&rdquo;…: classes, types, values in their currencies, dates and the kind of source. Names and identifiers stay here. Reporting currency {preview.reportingCurrency}.
        </li>
        {preview.taxFacts.length > 0 && (
          <li data-testid="connector-preview-tax-facts">
            The tax facts you recorded: {preview.taxFacts.map((f) => `${f.label} ${f.fact.toLowerCase()}: ${f.value}`).join("; ")}. Only the value and its date; never the account&apos;s registration or institution.
          </li>
        )}
        <li>
          This proposal&apos;s targets and its {preview.actions} action{preview.actions === 1 ? "" : "s"} (amounts only), and exchange rates. Other alternatives aren&apos;t shared.
        </li>
        {preview.statements.length > 0 && (
          <li>
            Whether each imported statement was read completely ({preview.statements.map((d) => `${d.label}: ${d.complete ? "complete" : "incomplete or unknown"}`).join("; ")}), never the statement or its file name.
          </li>
        )}
        <li>A reference to this engagement (share-only IDs and a fingerprint of its contents, no names), so the draft comes back to it. Stored encrypted.</li>
      </ul>
      <h3 className="text-[13px] font-semibold text-ink-900 pt-1">Free text shared, word for word</h3>
      <p className="text-[12px] text-ink-600" data-testid="connector-free-text-note">
        This is the only text written by you that is shared. Stratovell doesn&apos;t edit it, so if it mentions names or other personal details, those are shared too. Change it in Stratovell before sharing if needed.
      </p>
      {preview.freeText.length === 0 ? (
        <p className="text-[13px] text-ink-700" data-testid="connector-free-text">None.</p>
      ) : (
        <ul className="text-[13px] text-ink-700 list-disc pl-5 space-y-0.5" data-testid="connector-free-text">
          {preview.freeText.map((f, i) => (
            <li key={i}>
              {f.what}: &ldquo;{f.text}&rdquo;
            </li>
          ))}
        </ul>
      )}
      <h3 className="text-[13px] font-semibold text-ink-900 pt-1">Never shared</h3>
      <p className="text-[13px] text-ink-700" data-testid="connector-never">
        {CONNECTOR_NEVER_SHARED.join("; ")}.
      </p>
      <p className="text-[13px] text-ink-600">
        The share lasts {grantHours} hours and is tied to this browser and this engagement. Stop it any time from Stratovell AI, under Claude connection. The draft comes back here for your review; nothing is added, approved or issued without you.
      </p>
      <details className="text-[12px]">
        <summary className="cursor-pointer text-ink-700">Show the exact data</summary>
        <pre className="mt-2 max-h-64 overflow-auto rounded bg-slatey-50 p-2 text-[11px]" data-testid="connector-exact">
          {JSON.stringify({ inputs, engagement }, null, 1)}
        </pre>
      </details>
    </section>
  );
}
