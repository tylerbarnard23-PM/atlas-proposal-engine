"use client";
import * as React from "react";
import { CheckCircle2 } from "lucide-react";
import { useAtlasStore } from "@/store/useStore";
import { Button } from "@/components/ui/Button";
import { Input, Label, Select } from "@/components/ui/Input";
import type { CandidateIdentifierRef, CandidateRecord, CurrencyCode, Recommendation } from "@/domain/types";
import { ASSET_CLASS_LABELS, ASSET_TYPE_LABELS } from "@/domain/assetTaxonomy";
import { CURRENCIES } from "@/domain/currencyConfigs";
import { ADVISOR_SIC_LABEL, candidateGaps, candidateName, candidateRestriction, restrictionIndustrySchemes, type CandidateReviewInput } from "@/engines/allocationProposal";
import { todayIso } from "@/utils/formatting";
import { cn } from "@/utils/cn";

// PR 6c-2 (docs/roadmap/COMPLETE_PROPOSALS.md): the advisor's review of a new candidate Claude proposed. It records what
// Stratovell can't supply (confirmed identification, a valuation input, a classification from SEC EDGAR or the advisor)
// and approves nothing. Claude's suggested class is shown as a suggestion and never prefilled; SEC SIC is never GICS.

export interface ReviewForm {
  confirmed: boolean;
  idType: "" | CandidateIdentifierRef["type"];
  idValue: string;
  price: string;
  currency: string;
  asOf: string;
  source: string;
  clsSource: "" | "sec_edgar" | "advisor";
  assetClass: string;
  securityType: string;
  /** Only when a reviewed restriction needs it (Codex review of ac050d7): a SIC code the advisor looked up. */
  sicCode: string;
  /** Only when a reviewed restriction needs it: the advisor's industry category. */
  category: string;
}

/** The form starts empty: nothing is assumed for the advisor, least of all Claude's suggested class. */
export const EMPTY_REVIEW_FORM: ReviewForm = { confirmed: false, idType: "", idValue: "", price: "", currency: "", asOf: "", source: "", clsSource: "", assetClass: "", securityType: "", sicCode: "", category: "" };

const ID_TYPES: { value: CandidateIdentifierRef["type"]; label: string }[] = [
  { value: "ticker", label: "Ticker" },
  { value: "isin", label: "ISIN" },
  { value: "cusip", label: "CUSIP" },
  { value: "figi", label: "FIGI" },
];
const idLabel = (t: CandidateIdentifierRef["type"]) => ID_TYPES.find((x) => x.value === t)?.label ?? t;
const SOURCE_LABEL = { openfigi: "OpenFIGI", sec_edgar: "SEC EDGAR" } as const;

/** Whether SEC EDGAR identified the candidate, so its SIC can be the classification's source. */
export const secIdentified = (c: CandidateRecord) => !!c.resolution?.sources.some((s) => s.source === "sec_edgar");

/** The advisor's form as the engine's review input. Only what the form can't leave to the engine is checked here. */
export function reviewInputFromForm(f: ReviewForm, c: CandidateRecord, needs: { sic: boolean; category: boolean } = { sic: false, category: false }): { ok: true; input: CandidateReviewInput } | { ok: false; error: string } {
  if (!f.confirmed) return { ok: false, error: "Confirm that this is the security you intend to propose." };
  const needsId = !c.identifier;
  if (needsId && (!f.idType || !f.idValue.trim())) return { ok: false, error: "Give the candidate's identifier (ticker, ISIN, CUSIP or FIGI)." };
  const raw = f.price.replace(/[,\s]/g, "");
  const price = raw === "" ? NaN : Number(raw);
  if (!Number.isFinite(price) || price <= 0) return { ok: false, error: "Enter the price as a positive number." };
  // Launch: with no SEC EDGAR identification the advisor's own classification is the only source, so it isn't asked.
  const clsSource = f.clsSource || (secIdentified(c) ? "" : "advisor");
  if (!clsSource) return { ok: false, error: "Choose where the classification comes from." };
  if (clsSource === "sec_edgar" && !secIdentified(c)) return { ok: false, error: "SEC EDGAR didn't identify this candidate, so its classification is your own." };
  // Codex review of b074d41: SEC EDGAR gives a fund no industry, so a SIC restriction needs the advisor's own entry.
  if (clsSource === "sec_edgar" && needs.sic && !c.resolution?.industry)
    return { ok: false, error: "SEC EDGAR gave no industry for it, so this client's industry restriction can't be checked. Choose your own classification and enter its industry code (SIC)." };
  // With SEC EDGAR as the source its own industry is used, so a typed code is only the advisor's own entry.
  const sic = clsSource === "advisor" ? f.sicCode.trim() : "";
  if (sic && !/^\d{4}$/.test(sic)) return { ok: false, error: "Enter the industry code (SIC) as four digits." };
  const category = f.category.trim();
  return {
    ok: true,
    input: {
      ...(needsId ? { identifier: { type: f.idType as CandidateIdentifierRef["type"], value: f.idValue.trim() } } : {}),
      valuation: { price, currency: f.currency as CurrencyCode, asOf: f.asOf, source: f.source.trim() },
      classification: {
        source: clsSource,
        assetClass: f.assetClass as CandidateReviewInput["classification"]["assetClass"],
        securityType: f.securityType as CandidateReviewInput["classification"]["securityType"],
        ...(sic ? { industry: { scheme: "sec_sic" as const, code: sic, label: "" } } : {}),
        ...(category ? { advisorCategory: category } : {}),
      },
    },
  };
}

/** The recorded review, back in the form, to change it. These are the advisor's own values. */
function formOf(c: CandidateRecord): ReviewForm {
  const r = c.review;
  if (!r) return EMPTY_REVIEW_FORM;
  return {
    confirmed: true,
    idType: c.identifier ? "" : (r.identifier?.type ?? ""),
    idValue: c.identifier ? "" : (r.identifier?.value ?? ""),
    price: String(r.valuation.price),
    currency: r.valuation.currency,
    asOf: r.valuation.asOf,
    source: r.valuation.source,
    clsSource: r.classification.source,
    assetClass: r.classification.assetClass,
    securityType: r.classification.securityType,
    sicCode: r.classification.source === "advisor" && r.classification.industry?.scheme === "sec_sic" ? (r.classification.industry.code ?? "") : "",
    category: r.classification.advisorCategory ?? "",
  };
}

const priceText = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 8 });
const industryText = (i: { scheme: string; code?: string; label: string }) =>
  i.scheme !== "sec_sic" ? i.label : i.label === ADVISOR_SIC_LABEL ? `SIC ${i.code ?? ""} (your entry)` : `SEC SIC ${i.code ?? ""} ${i.label}`.replace(/\s+/g, " ");

type Restriction = { kind: "blocked" | "unchecked"; text: string } | null;

export function CandidateReviewView({
  rec,
  gaps,
  restriction,
  onReview,
  needs = { sic: false, category: false },
}: {
  rec: Recommendation;
  gaps: string[];
  restriction: Restriction;
  onReview: (input: CandidateReviewInput) => { ok: true } | { ok: false; error: string };
  /** The industry schemes the client's reviewed restrictions need, so those fields are asked for only then. */
  needs?: { sic: boolean; category: boolean };
}) {
  const c = rec.destination!.candidate!;
  const review = c.review;
  const [editing, setEditing] = React.useState(!review);
  const [form, setForm] = React.useState<ReviewForm>(() => formOf(c));
  const [error, setError] = React.useState<string | null>(null);
  const sec = secIdentified(c);
  const id = c.review?.identifier ?? c.identifier;
  const set = <K extends keyof ReviewForm>(k: K, v: ReviewForm[K]) => setForm((f) => ({ ...f, [k]: v }));
  const fid = (k: string) => `cand-${rec.id}-${k}`;
  // PR 6c-3: a purchase Claude took from the advisor's approved list. Its review is the list entry (filled when the
  // decision was added, only if the entry hadn't changed since Claude saw it); otherwise it is reviewed here.
  const fromList = c.origin === "approved" ? c.approved : undefined;

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const parsed = reviewInputFromForm(form, c, needs);
    const result = parsed.ok ? onReview(parsed.input) : parsed;
    if (!result.ok) return setError(result.error);
    setError(null);
    setEditing(false);
  }

  return (
    <section
      id={`candidate-review-${rec.id}`}
      aria-labelledby={fid("h")}
      className={cn("mt-3 scroll-mt-24 rounded-lg bg-paper ring-1 ring-inset ring-ink-100", review ? "" : "border-l-4 border-gold-400")}
      data-testid="candidate-review"
    >
      <header className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-4 pt-3">
        <h5 id={fid("h")} className="font-serif text-[16px] text-ink-900">
          {fromList ? (review ? "From your approved list" : "From your approved list: review it here") : review ? "New candidate, reviewed" : "Review this new candidate"}
        </h5>
        <p className="text-[12px] text-ink-500">{fromList
            ? review
              ? "Your list entry is the review. Nothing is approved until you approve the purchase."
              : "Your list entry changed, so it isn't the review. Only your review makes it executable."
            : "Claude can propose it. Only your review makes it executable."}</p>
      </header>

      <div className="mt-2 grid border-y border-ink-100 sm:grid-cols-2">
        <div className="px-4 py-3">
          <h6 className="text-[12px] font-semibold text-ink-700">What Claude proposed</h6>
          <dl className="mt-1.5 space-y-1 text-[13px] text-ink-800">
            {fromList && (
              <div>
                <dt className="sr-only">Approved-list entry</dt>
                <dd className="font-medium">{fromList.name}</dd>
              </div>
            )}
            {c.identifier ? (
              <div>
                <dt className="sr-only">Identifier</dt>
                <dd className="tabular">{`${idLabel(c.identifier.type)} ${c.identifier.value}`}</dd>
              </div>
            ) : (
              <div>
                <dt className="text-ink-500">Described, not named</dt>
                <dd>{c.description}</dd>
              </div>
            )}
            {fromList ? (
              <div>
                <dt className="sr-only">Your entry</dt>
                <dd className="text-ink-600">
                  From your approved list. <span className="whitespace-nowrap">{`Your entry of ${fromList.updatedAt.slice(0, 10)}.`}</span>
                </dd>
              </div>
            ) : (
              <div>
                <dt className="sr-only">Suggested asset class</dt>
                <dd className="text-ink-600">{`Claude suggested ${ASSET_CLASS_LABELS[c.suggested.assetClass] ?? c.suggested.assetClass}: a suggestion, not a classification.`}</dd>
              </div>
            )}
          </dl>
        </div>
        <div className="border-t border-ink-100 px-4 py-3 sm:border-l sm:border-t-0">
          <h6 className="text-[12px] font-semibold text-ink-700">What the public record shows</h6>
          {c.resolution ? (
            <dl className="mt-1.5 space-y-1 text-[13px] text-ink-800">
              {c.resolution.issuerName && (
                <div>
                  <dt className="sr-only">Issuer</dt>
                  <dd className="font-medium">{c.resolution.issuerName}</dd>
                </div>
              )}
              {c.resolution.industry && (
                <div>
                  <dt className="sr-only">Industry</dt>
                  <dd>
                    {industryText(c.resolution.industry)} <span className="text-ink-500">(SEC&apos;s industry code, not GICS)</span>
                  </dd>
                </div>
              )}
              <div>
                <dt className="sr-only">Identifiers</dt>
                <dd className="tabular text-ink-600">
                  {[
                    c.resolution.identifiers.compositeFigi ? `Composite FIGI ${c.resolution.identifiers.compositeFigi}` : c.resolution.identifiers.figi ? `FIGI ${c.resolution.identifiers.figi}` : null,
                    c.resolution.identifiers.cik ? `SEC CIK ${c.resolution.identifiers.cik}` : null,
                  ]
                    .filter(Boolean)
                    .join(", ")}
                </dd>
              </div>
              <div>
                <dt className="sr-only">Sources</dt>
                <dd className="text-[12px] text-ink-500">
                  {c.resolution.sources.map((s) => `${SOURCE_LABEL[s.source]}, retrieved ${s.retrievedAt.slice(0, 10)}`).join("; ")}
                </dd>
              </div>
            </dl>
          ) : (
            <p className="mt-1.5 text-[13px] text-ink-600">
              {fromList ? "Not looked up: you identified it when you added it to your approved list." : review ? "Not looked up: you identified it in your review." : "Not looked up: a described candidate is identified by you, with the identifier you give below."}
            </p>
          )}
          <p className="mt-2 text-[12px] text-ink-500">Stratovell supplies no price, fee, performance or tax figure for it.</p>
        </div>
      </div>

      {restriction && (
        <p
          role="note"
          data-testid="candidate-restriction"
          className={cn("mx-4 mt-3 rounded px-2 py-1 text-[13px] ring-1 ring-inset", restriction.kind === "blocked" ? "bg-negative-50 text-negative-600 ring-negative-500/30" : "bg-warning-50 text-ink-800 ring-warning-500/40")}
        >
          {restriction.text}
        </p>
      )}

      {fromList && !review && (
        <p role="note" data-testid="candidate-approved-changed" className="mx-4 mt-3 rounded bg-warning-50 px-2 py-1 text-[13px] text-ink-800 ring-1 ring-inset ring-warning-500/40">
          Your approved-list entry for {fromList.name} changed or was removed after Claude proposed it, so it isn&apos;t used as the review. Review the purchase here.
        </p>
      )}

      {review && !editing ? (
        <div className="px-4 py-3" data-testid="candidate-reviewed">
          <dl className="grid gap-x-4 gap-y-1.5 text-[13px] sm:grid-cols-[9.5rem_1fr]">
            <dt className="text-ink-500">Identification</dt>
            <dd className="text-ink-800">
              <CheckCircle2 className="mr-1 inline h-3.5 w-3.5 text-positive-600" aria-hidden />
              {`Confirmed ${review.identifiedAt.slice(0, 10)}${id ? `: ${idLabel(id.type)} ${id.value}` : ""}`}
            </dd>
            <dt className="text-ink-500">Valuation input</dt>
            <dd className="tabular text-ink-800">{`${priceText(review.valuation.price)} ${review.valuation.currency} as of ${review.valuation.asOf}. Source: ${review.valuation.source}`}</dd>
            <dt className="text-ink-500">Classification</dt>
            <dd className="text-ink-800">
              {`${ASSET_CLASS_LABELS[review.classification.assetClass]}, ${ASSET_TYPE_LABELS[review.classification.securityType]}`}
              {review.classification.source === "sec_edgar"
                ? review.classification.industry
                  ? `. Industry ${industryText(review.classification.industry)}, from SEC EDGAR (not GICS)`
                  : ". Industry from SEC EDGAR"
                : review.classification.industry
                  ? `. Your classification, industry ${industryText(review.classification.industry)}`
                  : ". Your classification"}
              {review.classification.advisorCategory ? `. Your industry category: ${review.classification.advisorCategory}` : ""}
            </dd>
          </dl>
          {gaps.length > 0 && (
            <ul className="mt-2 list-disc pl-5 text-[13px] text-warning-600">
              {gaps.map((g) => (
                <li key={g}>{g}</li>
              ))}
            </ul>
          )}
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <Button size="sm" variant="secondary" onClick={() => setEditing(true)} data-testid="candidate-review-change">
              Change the review
            </Button>
            {rec.approvedByAdvisor && <p className="text-[12px] text-ink-500">This purchase is approved: changing its review returns it to review.</p>}
          </div>
        </div>
      ) : (
        <form className="space-y-4 px-4 py-3" onSubmit={submit} noValidate>
          <fieldset className="grid gap-x-4 gap-y-2 sm:grid-cols-[9.5rem_1fr]">
            <legend className="sr-only">Identification</legend>
            <p aria-hidden className="text-[13px] font-medium text-ink-700">
              Identification
            </p>
            <div className="space-y-2">
              {!c.identifier && (
                <div className="grid grid-cols-[8rem_1fr] gap-2">
                  <div>
                    <Label htmlFor={fid("idtype")}>Identifier type</Label>
                    <Select id={fid("idtype")} value={form.idType} onChange={(e) => set("idType", e.target.value as ReviewForm["idType"])}>
                      <option value="">Choose</option>
                      {ID_TYPES.map((t) => (
                        <option key={t.value} value={t.value}>
                          {t.label}
                        </option>
                      ))}
                    </Select>
                  </div>
                  <div>
                    <Label htmlFor={fid("idvalue")}>Identifier</Label>
                    <Input id={fid("idvalue")} value={form.idValue} onChange={(e) => set("idValue", e.target.value)} autoComplete="off" spellCheck={false} data-testid="candidate-identifier-value" />
                  </div>
                </div>
              )}
              <label className="flex items-start gap-2 text-[13px] text-ink-800">
                <input type="checkbox" data-resolve className="mt-0.5 h-4 w-4 accent-navy-700" checked={form.confirmed} onChange={(e) => set("confirmed", e.target.checked)} data-testid="candidate-confirm" />
                <span>{c.identifier ? `I've confirmed that ${candidateName(c)} is the security I intend to propose.` : "I've confirmed the identifier above is the security I intend to propose."}</span>
              </label>
            </div>
          </fieldset>

          <fieldset className="grid gap-x-4 gap-y-2 sm:grid-cols-[9.5rem_1fr]">
            <legend className="sr-only">Valuation input</legend>
            <p aria-hidden className="text-[13px] font-medium text-ink-700">
              Valuation input
            </p>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-[7rem_6.5rem_10rem]">
              <div>
                <Label htmlFor={fid("price")}>Price</Label>
                <Input id={fid("price")} name="price" inputMode="decimal" autoComplete="off" value={form.price} onChange={(e) => set("price", e.target.value)} className="tabular" />
              </div>
              <div>
                <Label htmlFor={fid("currency")}>Currency</Label>
                <Select id={fid("currency")} value={form.currency} onChange={(e) => set("currency", e.target.value)}>
                  <option value="">Choose</option>
                  {CURRENCIES.map((x) => (
                    <option key={x.code} value={x.code}>
                      {x.code}
                    </option>
                  ))}
                </Select>
              </div>
              <div className="col-span-2 sm:col-span-1">
                <Label htmlFor={fid("asof")}>As of</Label>
                <Input id={fid("asof")} type="date" max={todayIso()} value={form.asOf} onChange={(e) => set("asOf", e.target.value)} />
              </div>
              <div className="col-span-2 sm:col-span-3">
                <Label htmlFor={fid("source")}>Where the price comes from</Label>
                <Input id={fid("source")} name="source" maxLength={200} value={form.source} onChange={(e) => set("source", e.target.value)} placeholder="For example: custodian quote, prospectus NAV" />
              </div>
            </div>
          </fieldset>

          <fieldset className="grid gap-x-4 gap-y-2 sm:grid-cols-[9.5rem_1fr]">
            <legend className="sr-only">Classification</legend>
            <p aria-hidden className="text-[13px] font-medium text-ink-700">
              Classification
            </p>
            <div className="space-y-2">
              {sec ? (
              <div className="space-y-1 text-[13px] text-ink-800" role="radiogroup" aria-label="Where the classification comes from">
                  <label className="flex items-start gap-2">
                    <input type="radio" name={fid("cls")} value="sec_edgar" className="mt-0.5 accent-navy-700" checked={form.clsSource === "sec_edgar"} onChange={() => set("clsSource", "sec_edgar")} />
                    <span>
                      {c.resolution?.industry
                        ? `SEC EDGAR: its industry is ${industryText(c.resolution.industry)}`
                        : needs.sic
                          ? "SEC EDGAR identified it, without an industry. To check this client's industry restriction, choose your own classification and enter its SIC code."
                          : "SEC EDGAR identified it"}
                    </span>
                  </label>
                <label className="flex items-start gap-2">
                  <input type="radio" name={fid("cls")} value="advisor" className="mt-0.5 accent-navy-700" checked={form.clsSource === "advisor"} onChange={() => set("clsSource", "advisor")} />
                  <span>My own classification</span>
                </label>
              </div>
              ) : (
                <p className="text-[12px] text-ink-500">
                  {fromList ? "A security from your approved list isn't looked up, so the classification is yours." : "No public source classifies this candidate, so the classification is yours."}
                </p>
              )}
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-[12rem_12rem]">
                <div>
                  <Label htmlFor={fid("class")}>Asset class</Label>
                  <Select id={fid("class")} value={form.assetClass} onChange={(e) => set("assetClass", e.target.value)}>
                    <option value="">Choose</option>
                    {Object.entries(ASSET_CLASS_LABELS)
                      .filter(([k]) => k !== "liability")
                      .map(([k, label]) => (
                        <option key={k} value={k}>
                          {label}
                        </option>
                      ))}
                  </Select>
                </div>
                <div>
                  <Label htmlFor={fid("type")}>Security type</Label>
                  <Select id={fid("type")} value={form.securityType} onChange={(e) => set("securityType", e.target.value)}>
                    <option value="">Choose</option>
                    {Object.entries(ASSET_TYPE_LABELS).map(([k, label]) => (
                      <option key={k} value={k}>
                        {label}
                      </option>
                    ))}
                  </Select>
                </div>
              </div>
              {/* Codex review of ac050d7: asked for only when this client's reviewed restriction needs it. */}
              {((needs.sic && form.clsSource !== "sec_edgar") || needs.category) && (
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-[12rem_12rem]">
                  {needs.sic && form.clsSource !== "sec_edgar" && (
                    <div>
                      <Label htmlFor={fid("sic")}>Industry code (SIC)</Label>
                      <Input id={fid("sic")} inputMode="numeric" maxLength={4} autoComplete="off" value={form.sicCode} onChange={(e) => set("sicCode", e.target.value)} className="tabular" data-testid="candidate-sic-code" />
                    </div>
                  )}
                  {needs.category && (
                    <div>
                      <Label htmlFor={fid("category")}>Your industry category</Label>
                      <Input id={fid("category")} maxLength={80} autoComplete="off" value={form.category} onChange={(e) => set("category", e.target.value)} data-testid="candidate-category" />
                    </div>
                  )}
                  <p className="col-span-2 text-[12px] text-ink-500">Needed to check this client&apos;s restriction on industries. A code you enter is kept as your own entry.</p>
                </div>
              )}
            </div>
          </fieldset>

          {error && (
            <p role="alert" className="text-[13px] font-medium text-negative-600" data-testid="candidate-review-error">
              {error}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-3 border-t border-ink-100 pt-3">
            <Button type="submit" size="sm" data-testid="candidate-review-record">
              Record review
            </Button>
            {review && (
              <Button type="button" size="sm" variant="ghost" onClick={() => { setForm(formOf(c)); setError(null); setEditing(false); }}>
                Cancel
              </Button>
            )}
            <p className="text-[12px] text-ink-500">Recording the review doesn&apos;t approve anything.{rec.approvedByAdvisor ? " This purchase is approved: changing its review returns it to review." : ""}</p>
          </div>
        </form>
      )}
    </section>
  );
}

/** The review panel for a candidate purchase, on the store. */
export function CandidateReview({ rec }: { rec: Recommendation }) {
  const client = useAtlasStore((s) => s.client);
  const reviewCandidate = useAtlasStore((s) => s.reviewCandidate);
  const c = rec.destination?.candidate;
  if (!c) return null;
  return <CandidateReviewView rec={rec} gaps={candidateGaps(rec, client)} restriction={candidateRestriction(client, c)} needs={restrictionIndustrySchemes(client)} onReview={(input) => reviewCandidate(rec.id, input)} />;
}
