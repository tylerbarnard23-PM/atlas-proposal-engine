"use client";

import * as React from "react";
import { useAtlasStore, SAMPLE_MODE } from "@/store/useStore";
import { CONNECTOR_NEVER_SHARED, type ConnectorPreview } from "@/copilot/connectorInputs";
import { newShareSalt } from "@/copilot/connectorMask";
import { buildShare, type ShareBuild } from "@/components/connector/shareBuild";
import { ShareModeChooser } from "@/components/connector/ShareModeChooser";

// #123: what a share uploads, built in the browser from the engagement open here, and the consent preview of exactly
// that. Used by the first Share (the consent page Claude opens) and by the share control on Stratovell AI, so both
// show the same thing and send the same thing (Codex's re-review of #125, finding 3). Built by shareBuild.

export type { ShareBuild } from "@/components/connector/shareBuild";

/** The share of this engagement, with this salt (a new one when none is given). */
export function useShareBuild(salt?: string | null): ShareBuild {
  const state = useAtlasStore();
  const [fresh] = React.useState(newShareSalt);
  const s = salt ?? fresh;
  return React.useMemo(() => buildShare(state, s, SAMPLE_MODE), [state, s]);
}

/** PR 6c-3: the consent line for the advisor's approved list: how many entries, which are named, never the price. */
export function PreviewApproved({ approved }: { approved: ConnectorPreview["approved"] | undefined }) {
  if (!approved?.count) return null;
  return (
    <li data-testid="connector-preview-approved">
      {approved.count === 1 ? "1 security" : `${approved.count} securities`} from your approved list, as &ldquo;Approved security 1&rdquo;, &ldquo;Approved security 2&rdquo;…: asset class, security type, your industry
      category or industry code (SIC), the valuation&apos;s currency and date, and when you last changed the entry; never the price or where it comes from.
      {approved.named.length > 0 ? ` Named by you, with its identifier: ${approved.named.map((n) => `${n.label} as ${n.name}`).join("; ")}.` : " Names and identifiers stay here."}
    </li>
  );
}

/**
 * Final usability task 1: the consent line for the concentrated positions shared, each with the level it reached and
 * never its percentage (addendum 3). A position outside the scope is shared with nothing that identifies it.
 */
export function PreviewConcentrations({ concentrations, recipient = "Claude" }: { concentrations: ConnectorPreview["concentrations"] | undefined; recipient?: string }) {
  if (!concentrations?.length) return null;
  const level = (c: { band: "review" | "critical" }) => (c.band === "critical" ? "12% or more" : "8% or more");
  const inScope = concentrations.filter((c) => !c.outsideScope);
  const outside = concentrations.filter((c) => c.outsideScope).length;
  return (
    <li data-testid="connector-preview-concentrations">
      Which positions are concentrated (8% or more of the household&apos;s investible assets) and whether each is 12% or more, so {recipient} knows where the
      client&apos;s intent is needed; never a position&apos;s exact percentage or the household&apos;s total.
      {inScope.length > 0 && ` In the scope: ${inScope.map((c) => `${c.label} (${level(c)})`).join("; ")}.`}
      {outside > 0 &&
        ` ${outside === 1 ? "1 position outside the scope" : `${outside} positions outside the scope`}, each only as concentrated ("Position N" or, for a security also held in the scope, that holding) with its level, without its name, identifier, account, amount or percentage.`}
    </li>
  );
}

export function SharePreview({ build, recipient, grantHours }: { build: ShareBuild; recipient: string; grantHours: number }) {
  const { preview, inputs, engagement } = build;
  return (
    <section className="space-y-2" data-testid="connector-preview">
      <ShareModeChooser />
      <h2 className="text-[14px] font-semibold text-ink-900 pt-2">What {recipient} will receive</h2>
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
        <li data-testid="connector-preview-holdings">
          {preview.holdings} holding{preview.holdings === 1 ? "" : "s"} in them, as &ldquo;Holding 1&rdquo;, &ldquo;Holding 2&rdquo;…: classes, types, values in their currencies, dates and the kind of source.{" "}
          {preview.namedSecurities.length === 0 ? "Names and identifiers stay here." : "Names and identifiers stay here, except for the holdings you named below."} Reporting currency {preview.reportingCurrency}.
        </li>
        {preview.namedSecurities.length > 0 && (
          <li data-testid="connector-preview-named">
            <strong>Named by you</strong>, each with its ticker, its issuer&apos;s name where recorded and a fund&apos;s largest holdings: {preview.namedSecurities.map((n) => `${n.label} as ${n.name}`).join("; ")}
          </li>
        )}
        {preview.classifications > 0 && (
          <li data-testid="connector-preview-classifications">
            How {preview.classifications} of them {preview.classifications === 1 ? "is" : "are"} classified: security type, asset class, issuer country, currency, industry and fund weights by country and currency, each with its source, date and status. Never a CIK or FIGI.
          </li>
        )}
        <PreviewApproved approved={preview.approved} />
        <PreviewConcentrations concentrations={preview.concentrations} recipient={recipient} />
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
