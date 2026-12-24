"use client";

import * as React from "react";
import { useAtlasStore, SAMPLE_MODE } from "@/store/useStore";
import { CONNECTOR_NEVER_SHARED, type ConnectorPreview } from "@/copilot/connectorInputs";
import { newShareSalt } from "@/copilot/connectorMask";
import { buildShare, type ShareBuild } from "@/components/connector/shareBuild";
import { ShareModeChooser } from "@/components/connector/ShareModeChooser";
import { ACCOUNT_TYPE_LABELS } from "@/domain/accountTaxonomy";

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
      {approved.count === 1 ? "1 security" : `${approved.count} securities`} from your approved list: asset class, security type, your industry category or industry code (SIC), the valuation&apos;s
      currency and date, and when you last changed the entry; never the price or where it comes from.
      {approved.named.length > 0 && ` Named by you, with its identifier: ${approved.named.map((n) => `${n.label} as ${n.name}`).join("; ")}.`}
    </li>
  );
}

/**
 * Final usability task 1: the consent line for the concentrated positions shared, each with the level it reached and
 * never its percentage (addendum 3). A position outside the scope is shared with nothing that identifies it.
 */
export function PreviewConcentrations({ concentrations }: { concentrations: ConnectorPreview["concentrations"] | undefined }) {
  if (!concentrations?.length) return null;
  const level = (c: { band: "review" | "critical" }) => (c.band === "critical" ? "12% or more" : "8% or more");
  const inScope = concentrations.filter((c) => !c.outsideScope);
  const outside = concentrations.length - inScope.length;
  const parts = [
    ...inScope.map((c) => `${c.label} (${level(c)})`),
    ...(outside > 0 ? [`${outside === 1 ? "1 position outside the scope" : `${outside} positions outside the scope`}, without its name, identifier, account, amount or percentage`] : []),
  ];
  return <li data-testid="connector-preview-concentrations">Concentrated positions: {parts.join("; ")}.</li>;
}

/** The account type in words, as Stratovell shows it elsewhere; an unknown key is shown as it is. */
const typeLabel = (t: string) => (ACCOUNT_TYPE_LABELS as Record<string, string>)[t] ?? t;

const H3 = "text-[13px] font-semibold text-ink-900 pt-1";
const LIST = "text-[13px] text-ink-700 list-disc pl-5 space-y-1";

/**
 * UI polish PR 6 (docs/roadmap/UI_POLISH_PR6_SHARING.md): what the share contains, as three lists that say each thing
 * once: Shared, Shared under a label (masking) and Never shared. Built from the same ShareBuild that is sent. The in-app
 * share step shows it under its own "What Claude will receive" summary, so it passes heading={false}.
 */
export function SharePreview({ build, recipient, grantHours, heading = true }: { build: ShareBuild; recipient: string; grantHours: number; heading?: boolean }) {
  const { preview, inputs, engagement } = build;
  const named = preview.namedSecurities.length > 0;
  const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
  return (
    <section className="space-y-2" data-testid="connector-preview">
      <ShareModeChooser />
      {heading && <h2 className="text-[14px] font-semibold text-ink-900 pt-2">What {recipient} will receive</h2>}

      <h3 className={H3}>Shared</h3>
      <ul className={LIST} data-testid="connector-shared">
        <li data-testid="connector-preview-brief">
          The reviewed client brief: {plural(preview.briefShared, "reviewed answer")}.
          {preview.briefWithheld.length > 0 && (
            <>
              {" "}
              <strong>Not reviewed yet, so shown to {recipient} as unknown:</strong> {preview.briefWithheld.join(", ")}.
            </>
          )}
        </li>
        <li data-testid="connector-preview-accounts">
          Accounts in this proposal&apos;s scope: {preview.accounts.map((a) => `${a.label} (${typeLabel(a.type)}, ${a.currency})`).join(", ") || "none"}. Reporting currency {preview.reportingCurrency}.
        </li>
        <li data-testid="connector-preview-holdings">{plural(preview.holdings, "holding")} in them: asset class, type, value in its currency, date and the kind of source.</li>
        {named && (
          <li data-testid="connector-preview-named">
            <strong>Named by you</strong>, each with its ticker, its issuer&apos;s name where recorded and a fund&apos;s largest holdings: {preview.namedSecurities.map((n) => `${n.label} as ${n.name}`).join("; ")}.
          </li>
        )}
        {preview.classifications > 0 && (
          <li data-testid="connector-preview-classifications">
            How {preview.classifications} of them {preview.classifications === 1 ? "is" : "are"} classified: security type, asset class, issuer country, currency, industry and fund weights by country
            and currency, each with its source, date and status.
          </li>
        )}
        <PreviewApproved approved={preview.approved} />
        <PreviewConcentrations concentrations={preview.concentrations} />
        {preview.taxFacts.length > 0 && (
          <li data-testid="connector-preview-tax-facts">The tax facts you recorded, each with its date: {preview.taxFacts.map((f) => `${f.label} ${f.fact.toLowerCase()}: ${f.value}`).join("; ")}.</li>
        )}
        <li>This proposal&apos;s targets, its {plural(preview.actions, "action")} (amounts only) and exchange rates.</li>
        {preview.statements.length > 0 && (
          <li>Whether each imported statement was read completely: {preview.statements.map((d) => `${d.label}: ${d.complete ? "complete" : "incomplete or unknown"}`).join("; ")}.</li>
        )}
      </ul>
      <h4 className="text-[12px] font-semibold text-ink-800">Free text, shared word for word</h4>
      <p className="text-[12px] text-ink-600" data-testid="connector-free-text-note">
        The only text you wrote that is shared. Stratovell doesn&apos;t edit it, so if it mentions names or other personal details, those are shared too. Change it here before sharing if needed.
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

      <h3 className={H3}>Shared under a label</h3>
      <ul className={LIST} data-testid="connector-masked">
        <li>
          Accounts as &ldquo;Account 1&rdquo;, &ldquo;Account 2&rdquo;…, holdings as &ldquo;Holding 1&rdquo;, &ldquo;Holding 2&rdquo;…
          {preview.approved?.count ? <>, approved securities as &ldquo;Approved security 1&rdquo;…</> : null}
          {named && ", except the holdings you named"}
        </li>
        <li>Concentration as a level: 8% or 12% or more of the household&apos;s investible assets.</li>
        <li>This engagement as share-only IDs and a fingerprint of its contents, stored encrypted, so the draft comes back to it.</li>
      </ul>

      <h3 className={H3}>Never shared</h3>
      <p className="text-[13px] text-ink-700" data-testid="connector-never">
        {CONNECTOR_NEVER_SHARED.join("; ")}.
      </p>

      <p className="text-[13px] text-ink-600">
        The share lasts {grantHours} hours and covers this browser and this engagement only. Stop it any time from Stratovell AI, under Claude connection. {recipient}&apos;s draft comes back here,
        and nothing is added, approved or issued without you.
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
