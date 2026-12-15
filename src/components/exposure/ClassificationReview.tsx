"use client";

import * as React from "react";
import type { SecurityClassification } from "@/domain/classification";
import type { AssetType, Holding } from "@/domain/types";
import { useAtlasStore } from "@/store/useStore";
import { classificationFor, industryLabel } from "@/engines/securityClassification";
import { proposedClassification } from "@/securityData/lookup";
import { Button } from "@/components/ui/Button";
import { formatCalendarDate } from "@/utils/formatting";
import { advisorRecord, countryInput, lookupBody, lookupIdentifier, lookupOutcome, type LookupOutcome } from "./classificationReview";

// PR 4: the advisor's review of one security's classification: where each fact came from, the advisor's corrections
// with reasons, Claude's suggestion kept apart, a public-data lookup that sends identifiers only, and manual entry.

const TYPES: { value: AssetType; label: string }[] = [
  { value: "stock", label: "Stock" },
  { value: "reit", label: "REIT share" },
  { value: "etf", label: "ETF" },
  { value: "mutual_fund", label: "Mutual fund" },
  { value: "corporate_bond", label: "Corporate bond" },
  { value: "treasury", label: "Treasury" },
  { value: "municipal_bond", label: "Municipal bond" },
  { value: "sovereign_bond", label: "Sovereign bond" },
  { value: "cash", label: "Cash" },
  { value: "custom", label: "Other" },
];
const typeLabel = (t: AssetType) => TYPES.find((x) => x.value === t)?.label ?? t.replace(/_/g, " ");
const STATUS: Record<SecurityClassification["provenance"]["status"], string> = {
  verified: "Verified source",
  advisor_entered: "Advisor-entered",
  ai_suggested: "Claude suggestion",
  unknown: "Not yet classified",
};
const SYNTHETIC = "Synthetic data for testing";

const field = "w-full rounded-md border border-ink-200 bg-white px-3 py-2 text-sm text-ink-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-navy-400";

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[9rem_1fr] gap-3 py-1.5 text-sm">
      <dt className="text-ink-500">{label}</dt>
      <dd className="text-ink-900">{children}</dd>
    </div>
  );
}

/** `lookupAvailable`: whether this server offers the public-data lookup (docs/roadmap/LAUNCH_CONFIGURATION.md). */
export function ClassificationReview({ keyName, holding, name, lookupAvailable = false }: { keyName: string; holding?: Holding; name: string; lookupAvailable?: boolean }) {
  const record = useAtlasStore((s) => classificationFor(s.classifications, keyName));
  const recordClassification = useAtlasStore((s) => s.recordClassification);
  const correct = useAtlasStore((s) => s.correctClassificationField);
  const accept = useAtlasStore((s) => s.acceptClassificationSuggestion);
  const remove = useAtlasStore((s) => s.removeClassification);
  const [message, setMessage] = React.useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const done = (r: { ok: true } | { ok: false; error: string }, ok: string) => setMessage(r.ok ? { tone: "ok", text: ok } : { tone: "error", text: r.error });

  const id = lookupAvailable ? lookupIdentifier(holding) : null;
  const [securityType, setSecurityType] = React.useState<AssetType>(record?.securityType ?? holding?.assetType ?? "stock");
  const [lookup, setLookup] = React.useState<LookupOutcome | null>(null);
  const [busy, setBusy] = React.useState(false);
  async function runLookup() {
    if (!id) return;
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch("/api/security-data", { method: "POST", headers: { "content-type": "application/json" }, body: lookupBody([id]) });
      setLookup(lookupOutcome(res.status, await res.json().catch(() => ({}))));
    } catch {
      setLookup({ kind: "error", message: "The lookup couldn't reach the server. Try again, or enter the classification yourself." });
    } finally {
      setBusy(false);
    }
  }
  const preview = lookup?.kind === "found" ? proposedClassification({ securityType, assetClass: holding?.assetClass ?? record?.assetClass ?? "equity", currency: holding?.currency }, { ...lookup.facts, key: keyName }) : null;

  const [manual, setManual] = React.useState({ country: "", category: "" });
  const [fix, setFix] = React.useState<{ field: "issuerCountry" | "industry"; value: string; reason: string }>({ field: "industry", value: "", reason: "" });
  const [acceptReason, setAcceptReason] = React.useState("");
  const [confirmRemove, setConfirmRemove] = React.useState(false);

  return (
    <div className="space-y-6">
      <div>
        <p className="text-base font-semibold text-ink-900">{name}</p>
        <p className="text-sm text-ink-500">{holding?.identifier ? `${holding.identifier.type.toUpperCase()} ${holding.identifier.value} on the statement` : "No identifier on the statement"}</p>
      </div>

      {message && (
        <p role="status" className={message.tone === "ok" ? "rounded-md bg-navy-50 px-3 py-2 text-sm text-navy-800" : "rounded-md bg-negative-50 px-3 py-2 text-sm text-negative-600"}>
          {message.text}
        </p>
      )}

      {record ? (
        <section aria-labelledby="cls-record">
          <h4 id="cls-record" className="mb-1 text-sm font-semibold text-ink-900">
            Recorded classification
          </h4>
          <dl className="divide-y divide-ink-100">
            <Fact label="Status">{STATUS[record.provenance.status]}{record.provenance.source === "synthetic_fixture" ? ` (${SYNTHETIC})` : ""}</Fact>
            <Fact label="Source">{record.provenance.sourceDetail ?? record.provenance.source}</Fact>
            {(record.provenance.effectiveDate || record.provenance.retrievedAt) && <Fact label="Date">{formatCalendarDate(record.provenance.effectiveDate ?? record.provenance.retrievedAt)}</Fact>}
            {record.provenance.methodology && <Fact label="Method">{record.provenance.methodology}</Fact>}
            <Fact label="Security type">{typeLabel(record.securityType)}</Fact>
            {record.issuerName && <Fact label="Issuer">{record.issuerName}</Fact>}
            <Fact label="Issuer country">{record.issuerCountry ?? (record.issuerLocationCode ? `Not a country the source states (location code ${record.issuerLocationCode})` : "Not stated")}</Fact>
            {record.industry && <Fact label="Industry">{industryLabel(record.industry)}</Fact>}
            {record.fund && (
              <Fact label="Fund data">
                {record.fund.source}, covering {record.fund.coveragePct}% of the fund; the rest is not available.
                {record.fund.caveat && <span className="mt-1 block text-xs text-ink-500">{record.fund.caveat}</span>}
              </Fact>
            )}
          </dl>
          {record.corrections.length > 0 && (
            <div className="mt-3">
              <h5 className="text-sm font-medium text-ink-800">Advisor corrections</h5>
              <ul className="mt-1 space-y-1 text-sm text-ink-700">
                {record.corrections.map((k, i) => (
                  <li key={i}>
                    {formatCalendarDate(k.at)}: {k.field === "industry" ? "industry" : k.field === "issuerCountry" ? "issuer country" : k.field} set to{" "}
                    {typeof k.to === "object" && k.to ? (k.to as { label?: string }).label : String(k.to ?? "not stated")}. {k.reason}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      ) : (
        <p className="text-sm text-ink-600">This security has no classification yet. Its exposure shows as Not available until one is recorded.</p>
      )}

      {record?.suggestion && (
        <section aria-labelledby="cls-suggestion" className="rounded-md border border-dashed border-gold-300 bg-gold-50/60 p-4">
          <h4 id="cls-suggestion" className="text-sm font-semibold text-ink-900">
            Claude suggests
          </h4>
          <p className="mt-1 text-sm text-ink-700">
            {[
              record.suggestion.fields.securityType && `security type ${typeLabel(record.suggestion.fields.securityType)}`,
              record.suggestion.fields.industry && industryLabel(record.suggestion.fields.industry),
              record.suggestion.fields.issuerCountry && `issuer country ${record.suggestion.fields.issuerCountry}`,
            ]
              .filter(Boolean)
              .join("; ")}
            . Unverified, and not counted in any exposure until you accept it.
          </p>
          <label className="mt-3 block text-sm text-ink-700">
            Your reason for accepting
            <input className={`${field} mt-1`} value={acceptReason} onChange={(e) => setAcceptReason(e.target.value)} />
          </label>
          <Button className="mt-2" size="sm" variant="secondary" disabled={!acceptReason.trim()} onClick={() => done(accept(keyName, acceptReason), "Suggestion accepted as your correction.")}>
            Accept suggestion
          </Button>
        </section>
      )}

      {lookupAvailable && <section aria-labelledby="cls-lookup">
        <h4 id="cls-lookup" className="text-sm font-semibold text-ink-900">
          Public data
        </h4>
        {id ? (
          <>
            <p className="mt-1 text-sm text-ink-600">
              Looks up {id.type.toUpperCase()} {id.value} in public sources. Only the identifier is sent: no name, amount or client detail.
            </p>
            <label className="mt-2 block text-sm text-ink-700">
              Security type
              <select className={`${field} mt-1`} value={securityType} onChange={(e) => setSecurityType(e.target.value as AssetType)}>
                {TYPES.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </select>
            </label>
            <Button className="mt-2" size="sm" variant="secondary" loading={busy} onClick={runLookup}>
              Look up public data
            </Button>
            {lookup && lookup.kind !== "found" && <p className="mt-2 text-sm text-ink-700">{lookup.message}</p>}
            {preview && (
              <div className="mt-3 rounded-md border border-ink-200 p-3 text-sm">
                <p className="font-medium text-ink-900">{preview.record.issuerName ?? "What the sources returned"}</p>
                <ul className="mt-1 list-disc pl-5 text-ink-700">
                  {preview.record.industry && <li>{industryLabel(preview.record.industry)}</li>}
                  {preview.record.issuerCountry && <li>Issuer country {preview.record.issuerCountry}</li>}
                  {preview.record.fund && <li>{preview.record.fund.source}, covering {preview.record.fund.coveragePct}% of the fund</li>}
                  {preview.record.identifiers?.compositeFigi && <li>FIGI {preview.record.identifiers.compositeFigi}</li>}
                </ul>
                {[...(lookup?.kind === "found" ? lookup.facts.notes : []), ...preview.notes].map((n) => (
                  <p key={n} className="mt-1 text-xs text-ink-500">
                    {n}
                  </p>
                ))}
                <Button
                  className="mt-2"
                  size="sm"
                  onClick={() => {
                    const r = recordClassification(preview.record);
                    if (r.ok) {
                      setLookup(null);
                      setMessage({ tone: "ok", text: r.conflicts.length ? `Recorded. ${r.conflicts.length} of your corrections differ from the new source data and were kept.` : "Recorded from the public sources." });
                    } else setMessage({ tone: "error", text: r.error });
                  }}
                >
                  Record this classification
                </Button>
              </div>
            )}
          </>
        ) : (
          <p className="mt-1 text-sm text-ink-600">A lookup needs a ticker, ISIN or CUSIP on the statement. Enter the classification yourself instead.</p>
        )}
      </section>}

      {!record || record.provenance.status === "unknown" ? (
        <section aria-labelledby="cls-manual">
          <h4 id="cls-manual" className="text-sm font-semibold text-ink-900">
            Enter it yourself
          </h4>
          <div className="mt-2 grid gap-3 sm:grid-cols-2">
            {!id && (
              <label className="block text-sm text-ink-700 sm:col-span-2">
                Security type
                <select className={`${field} mt-1`} value={securityType} onChange={(e) => setSecurityType(e.target.value as AssetType)}>
                  {TYPES.map((t) => (
                    <option key={t.value} value={t.value}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label className="block text-sm text-ink-700">
              Issuer country (two letters)
              <input className={`${field} mt-1`} value={manual.country} maxLength={2} onChange={(e) => setManual({ ...manual, country: e.target.value })} placeholder="US" />
            </label>
            <label className="block text-sm text-ink-700">
              Your industry category
              <input className={`${field} mt-1`} value={manual.category} onChange={(e) => setManual({ ...manual, category: e.target.value })} placeholder="Optional" />
            </label>
          </div>
          <Button
            className="mt-3"
            size="sm"
            onClick={() => {
              const c = countryInput(manual.country);
              if (!c.ok) return setMessage({ tone: "error", text: c.error });
              const r = recordClassification(
                advisorRecord({ key: keyName, securityType, assetClass: holding?.assetClass ?? record?.assetClass ?? "equity", issuerCountry: c.code, category: manual.category, at: new Date().toISOString() })
              );
              done(r, "Saved as advisor-entered.");
            }}
          >
            Save classification
          </Button>
        </section>
      ) : (
        <section aria-labelledby="cls-correct">
          <h4 id="cls-correct" className="text-sm font-semibold text-ink-900">
            Correct a field
          </h4>
          <p className="mt-1 text-sm text-ink-600">Your correction wins over the source and is kept with its reason. A later source change is shown to you, not applied over it.</p>
          <div className="mt-2 grid gap-3 sm:grid-cols-2">
            <label className="block text-sm text-ink-700">
              Field
              <select className={`${field} mt-1`} value={fix.field} onChange={(e) => setFix({ ...fix, field: e.target.value as "issuerCountry" | "industry" })}>
                <option value="industry">Industry (your category)</option>
                <option value="issuerCountry">Issuer country</option>
              </select>
            </label>
            <label className="block text-sm text-ink-700">
              New value
              <input className={`${field} mt-1`} value={fix.value} onChange={(e) => setFix({ ...fix, value: e.target.value })} placeholder={fix.field === "issuerCountry" ? "US, or blank for not stated" : "Category name"} />
            </label>
            <label className="block text-sm text-ink-700 sm:col-span-2">
              Reason
              <input className={`${field} mt-1`} value={fix.reason} onChange={(e) => setFix({ ...fix, reason: e.target.value })} />
            </label>
          </div>
          <Button
            className="mt-3"
            size="sm"
            variant="secondary"
            disabled={!fix.reason.trim()}
            onClick={() => {
              if (fix.field === "issuerCountry") {
                const c = countryInput(fix.value);
                if (!c.ok) return setMessage({ tone: "error", text: c.error });
                return done(correct(keyName, "issuerCountry", c.code, fix.reason), "Correction saved.");
              }
              const label = fix.value.trim();
              done(correct(keyName, "industry", label ? { scheme: "advisor_category", label } : undefined, fix.reason), "Correction saved.");
            }}
          >
            Save correction
          </Button>
        </section>
      )}

      {record && (
        <div className="border-t border-ink-100 pt-4">
          {confirmRemove ? (
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-sm text-ink-700">Remove it and its corrections? Its exposure goes back to Not available.</p>
              <Button size="sm" variant="danger" onClick={() => (remove(keyName), setConfirmRemove(false), setMessage({ tone: "ok", text: "Classification removed. Its exposure shows as Not available." }))}>
                Remove
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setConfirmRemove(false)}>
                Keep it
              </Button>
            </div>
          ) : (
            <Button size="sm" variant="ghost" onClick={() => setConfirmRemove(true)}>
              Remove classification
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
