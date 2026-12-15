"use client";

import * as React from "react";
import { useAtlasStore } from "@/store/useStore";
import { Card, CardBody } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Input, Label, Select } from "@/components/ui/Input";
import type { ApprovedSecurity, CandidateIdentifierRef, CurrencyCode } from "@/domain/types";
import { ASSET_CLASS_LABELS, ASSET_TYPE_LABELS } from "@/domain/assetTaxonomy";
import { CURRENCIES } from "@/domain/currencyConfigs";
import { MAX_APPROVED_LIST, type ApprovedSecurityInput } from "@/engines/allocationProposal";
import { todayIso } from "@/utils/formatting";
import { cn } from "@/utils/cn";

// PR 6c-3 (docs/roadmap/COMPLETE_PROPOSALS.md): the advisor's approved list on the Allocation desk. Securities the advisor
// has already reviewed (identifier, valuation input, their own classification), so Claude can propose one by reference and
// the entry stands as its review. The list is the advisor's, copied into each engagement; saving it trades nothing.
// Claude never sees an entry's price or where it comes from, and an entry is unnamed unless the advisor ticks it.

export interface ApprovedForm {
  name: string;
  idType: "" | CandidateIdentifierRef["type"];
  idValue: string;
  price: string;
  currency: string;
  asOf: string;
  source: string;
  assetClass: string;
  securityType: string;
  /** Optional: a four-digit SEC SIC code the advisor looked up (kept as their entry, not SEC EDGAR's). */
  sicCode: string;
  /** Optional: the advisor's own industry category. */
  category: string;
}

/** Nothing is assumed for the advisor: no class, currency, price or source. */
export const EMPTY_APPROVED_FORM: ApprovedForm = { name: "", idType: "", idValue: "", price: "", currency: "", asOf: "", source: "", assetClass: "", securityType: "", sicCode: "", category: "" };

const ID_TYPES: { value: CandidateIdentifierRef["type"]; label: string }[] = [
  { value: "ticker", label: "Ticker" },
  { value: "isin", label: "ISIN" },
  { value: "cusip", label: "CUSIP" },
  { value: "figi", label: "FIGI" },
];
const idLabel = (t: CandidateIdentifierRef["type"]) => ID_TYPES.find((x) => x.value === t)?.label ?? t;
const priceText = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 8 });

/** The form as the shared validator's input. Only what the form can't leave to the validator is checked here. */
export function approvedInputFromForm(f: ApprovedForm): { ok: true; input: ApprovedSecurityInput } | { ok: false; error: string } {
  if (!f.name.trim()) return { ok: false, error: "Give the security's name." };
  if (!f.idType || !f.idValue.trim()) return { ok: false, error: "Give the security's identifier (ticker, ISIN, CUSIP or FIGI)." };
  const raw = f.price.replace(/[,\s]/g, "");
  const price = raw === "" ? NaN : Number(raw);
  if (!Number.isFinite(price) || price <= 0) return { ok: false, error: "Enter the price as a positive number." };
  const sic = f.sicCode.trim();
  if (sic && !/^\d{4}$/.test(sic)) return { ok: false, error: "Enter the SEC SIC code as four digits." };
  const category = f.category.trim();
  return {
    ok: true,
    input: {
      name: f.name.trim(),
      identifier: { type: f.idType, value: f.idValue.trim() },
      valuation: { price, currency: f.currency as CurrencyCode, asOf: f.asOf, source: f.source.trim() },
      classification: {
        source: "advisor",
        assetClass: f.assetClass as ApprovedSecurityInput["classification"]["assetClass"],
        securityType: f.securityType as ApprovedSecurityInput["classification"]["securityType"],
        ...(sic ? { industry: { scheme: "sec_sic" as const, code: sic, label: "" } } : {}),
        ...(category ? { advisorCategory: category } : {}),
      },
    },
  };
}

function formOf(e: ApprovedSecurity): ApprovedForm {
  const i = e.classification.industry;
  return {
    name: e.name,
    idType: e.identifier.type,
    idValue: e.identifier.value,
    price: String(e.valuation.price),
    currency: e.valuation.currency,
    asOf: e.valuation.asOf,
    source: e.valuation.source,
    assetClass: e.classification.assetClass,
    securityType: e.classification.securityType,
    sicCode: i?.scheme === "sec_sic" ? (i.code ?? "") : "",
    category: e.classification.advisorCategory ?? (i?.scheme === "advisor_category" ? i.label : ""),
  };
}

/** The classification as the advisor recorded it. A SIC code here is always their entry, and SEC SIC is not GICS. */
function classificationText(e: ApprovedSecurity): string {
  const c = e.classification;
  const parts = [`${ASSET_CLASS_LABELS[c.assetClass] ?? c.assetClass}, ${ASSET_TYPE_LABELS[c.securityType] ?? c.securityType}`];
  if (c.industry?.scheme === "sec_sic") parts.push(`SEC SIC ${c.industry.code ?? ""} (your entry)`);
  else if (c.industry?.scheme === "advisor_category" && c.industry.label !== c.advisorCategory) parts.push(c.industry.label);
  if (c.advisorCategory) parts.push(`your category: ${c.advisorCategory}`);
  return parts.join("; ");
}

function EntryForm({ base, onSave, onDone }: { base?: ApprovedSecurity; onSave: (input: ApprovedSecurityInput, id?: string) => string[]; onDone: () => void }) {
  const [form, setForm] = React.useState<ApprovedForm>(() => (base ? formOf(base) : EMPTY_APPROVED_FORM));
  const [errors, setErrors] = React.useState<string[]>([]);
  const set = <K extends keyof ApprovedForm>(k: K, v: ApprovedForm[K]) => setForm((f) => ({ ...f, [k]: v }));
  const key = React.useId();
  const fid = (k: string) => `appr-${key}-${k}`;
  function submit(e: React.FormEvent) {
    e.preventDefault();
    const parsed = approvedInputFromForm(form);
    const problems = parsed.ok ? onSave(parsed.input, base?.id) : [parsed.error];
    setErrors(problems);
    if (problems.length === 0) onDone();
  }
  return (
    <form onSubmit={submit} noValidate className="space-y-4 border-t border-ink-100 bg-paper px-4 py-4" data-testid="approved-form" aria-label={base ? `Change ${base.name}` : "Add a security to your approved list"}>
      <div className="grid gap-3 sm:grid-cols-[minmax(0,2fr)_7rem_minmax(0,1fr)]">
        <div>
          <Label htmlFor={fid("name")}>Security name</Label>
          <Input id={fid("name")} maxLength={120} autoComplete="off" value={form.name} onChange={(e) => set("name", e.target.value)} data-testid="approved-name" />
        </div>
        <div>
          <Label htmlFor={fid("idtype")}>Identifier</Label>
          <Select id={fid("idtype")} value={form.idType} onChange={(e) => set("idType", e.target.value as ApprovedForm["idType"])} data-testid="approved-id-type">
            <option value="">Choose</option>
            {ID_TYPES.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </Select>
        </div>
        <div>
          <Label htmlFor={fid("idvalue")}>Value</Label>
          <Input id={fid("idvalue")} autoComplete="off" spellCheck={false} value={form.idValue} onChange={(e) => set("idValue", e.target.value)} className="tabular uppercase" data-testid="approved-id-value" />
        </div>
      </div>

      <fieldset className="grid grid-cols-2 gap-3 sm:grid-cols-[7rem_6.5rem_10rem_minmax(0,1fr)]">
        <legend className="col-span-full mb-1 text-[12px] font-semibold text-ink-700">Valuation input (stays in Stratovell)</legend>
        <div>
          <Label htmlFor={fid("price")}>Price</Label>
          <Input id={fid("price")} inputMode="decimal" autoComplete="off" value={form.price} onChange={(e) => set("price", e.target.value)} className="tabular" data-testid="approved-price" />
        </div>
        <div>
          <Label htmlFor={fid("currency")}>Currency</Label>
          <Select id={fid("currency")} value={form.currency} onChange={(e) => set("currency", e.target.value)} data-testid="approved-currency">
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
          <Input id={fid("asof")} type="date" max={todayIso()} value={form.asOf} onChange={(e) => set("asOf", e.target.value)} data-testid="approved-asof" />
        </div>
        <div className="col-span-2 sm:col-span-1">
          <Label htmlFor={fid("source")}>Where the price comes from</Label>
          <Input id={fid("source")} maxLength={200} value={form.source} onChange={(e) => set("source", e.target.value)} placeholder="For example: custodian quote" data-testid="approved-source" />
        </div>
      </fieldset>

      <fieldset className="grid grid-cols-2 gap-3 sm:grid-cols-[12rem_12rem_7rem_minmax(0,1fr)]">
        <legend className="col-span-full mb-1 text-[12px] font-semibold text-ink-700">Your classification</legend>
        <div>
          <Label htmlFor={fid("class")}>Asset class</Label>
          <Select id={fid("class")} value={form.assetClass} onChange={(e) => set("assetClass", e.target.value)} data-testid="approved-class">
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
          <Select id={fid("type")} value={form.securityType} onChange={(e) => set("securityType", e.target.value)} data-testid="approved-type">
            <option value="">Choose</option>
            {Object.entries(ASSET_TYPE_LABELS).map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </Select>
        </div>
        <div>
          <Label htmlFor={fid("sic")}>SEC SIC code</Label>
          <Input id={fid("sic")} inputMode="numeric" maxLength={4} autoComplete="off" value={form.sicCode} onChange={(e) => set("sicCode", e.target.value)} className="tabular" placeholder="Optional" data-testid="approved-sic" />
        </div>
        <div>
          <Label htmlFor={fid("category")}>Your industry category</Label>
          <Input id={fid("category")} maxLength={80} autoComplete="off" value={form.category} onChange={(e) => set("category", e.target.value)} placeholder="Optional" data-testid="approved-category" />
        </div>
        <p className="col-span-full text-[12px] text-ink-500">An industry is needed only to check a client&apos;s restriction on industries. A SIC code you enter is kept as your entry; SEC SIC is not GICS.</p>
      </fieldset>

      {errors.length > 0 && (
        <div role="alert" className="space-y-0.5 text-[13px] font-medium text-negative-600" data-testid="approved-error">
          {errors.map((p) => (
            <p key={p}>{p}</p>
          ))}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" size="sm" data-testid="approved-save">
          {base ? "Save changes" : "Add to approved list"}
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={onDone}>
          Cancel
        </Button>
        <p className="text-[12px] text-ink-500">{base ? "A purchase Claude proposed from the earlier entry will need your review." : "Adding a security trades nothing."}</p>
      </div>
    </form>
  );
}

export function ApprovedListView({
  list,
  onSave,
  onRemove,
}: {
  list: ApprovedSecurity[];
  onSave: (input: ApprovedSecurityInput, id?: string) => string[];
  onRemove: (id: string) => void;
}) {
  const [editing, setEditing] = React.useState<string | "new" | null>(null);
  const [removing, setRemoving] = React.useState<string | null>(null);
  const full = list.length >= MAX_APPROVED_LIST;
  return (
    <Card data-testid="approved-list">
      <CardBody className="p-0!">
        <header className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2 px-4 pt-4 pb-3">
          <div className="min-w-0 max-w-[62ch] space-y-1">
            <h3 className="font-serif text-[17px] text-ink-900">Your approved list</h3>
            <p className="text-[13px] text-ink-600">
              Securities you have already reviewed. Claude can propose one by reference, and your entry stands as its review. Claude sees its class, type and industry, never the price or where it comes from, and its
              name only if you tick it when sharing.
            </p>
          </div>
          <div className="flex items-center gap-3">
            <span className="tabular text-[12px] text-ink-500" data-testid="approved-count">{`${list.length} of ${MAX_APPROVED_LIST}`}</span>
            {full ? (
              <span className="text-[12px] text-ink-600" data-testid="approved-list-full">
                The list is full. Remove an entry to add another.
              </span>
            ) : (
              editing !== "new" && (
                <Button size="sm" variant="secondary" onClick={() => setEditing("new")} data-testid="approved-add">
                  Add a security
                </Button>
              )
            )}
          </div>
        </header>

        {editing === "new" && <EntryForm onSave={onSave} onDone={() => setEditing(null)} />}

        {list.length === 0 ? (
          editing !== "new" && (
            <p className="border-t border-ink-100 px-4 py-4 text-[13px] text-ink-600" data-testid="approved-list-empty">
              No approved securities yet. Add the funds and securities you already recommend, so Claude can propose them without a fresh review each time.
            </p>
          )
        ) : (
          <ol className="divide-y divide-ink-100 border-t border-ink-100" aria-label="Approved securities">
            {list.map((e, i) => (
              <li key={e.id} data-testid={`approved-row-${e.id}`}>
                <div className="grid gap-x-4 gap-y-1 px-4 py-3 sm:grid-cols-[2rem_minmax(0,1.4fr)_minmax(0,1.3fr)_minmax(0,1.1fr)_auto] sm:items-baseline">
                  <span className="hidden tabular text-[12px] text-ink-400 sm:block" aria-hidden>
                    {i + 1}
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-[14px] font-medium text-ink-900">{e.name}</p>
                    <p className="tabular text-[12px] text-ink-600">{`${idLabel(e.identifier.type)} ${e.identifier.value}`}</p>
                  </div>
                  <p className="text-[13px] text-ink-700">{classificationText(e)}</p>
                  <div className="text-[13px] text-ink-700">
                    <p className="tabular">{`${priceText(e.valuation.price)} ${e.valuation.currency} as of ${e.valuation.asOf}`}</p>
                    <p className="text-[12px] text-ink-500">
                      {`Source: ${e.valuation.source}. `}
                      <span className="whitespace-nowrap">{`Changed ${e.updatedAt.slice(0, 10)}`}</span>
                    </p>
                  </div>
                  <div className="-ml-3 flex flex-wrap items-center gap-2 pt-1 sm:ml-0 sm:justify-end sm:pt-0">
                    {removing === e.id ? (
                      <>
                        <span className="text-[12px] text-ink-700">Remove it? Proposals keep the review they have.</span>
                        <Button size="sm" variant="secondary" onClick={() => { onRemove(e.id); setRemoving(null); }} data-testid={`approved-remove-confirm-${e.id}`}>
                          Remove
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => setRemoving(null)}>
                          Keep
                        </Button>
                      </>
                    ) : (
                      <>
                        <Button size="sm" variant="ghost" onClick={() => setEditing(e.id)} aria-label={`Change ${e.name}`} data-testid={`approved-edit-${e.id}`}>
                          Change
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => setRemoving(e.id)} aria-label={`Remove ${e.name}`} data-testid={`approved-remove-${e.id}`}>
                          Remove
                        </Button>
                      </>
                    )}
                  </div>
                </div>
                {editing === e.id && <EntryForm base={e} onSave={onSave} onDone={() => setEditing(null)} />}
              </li>
            ))}
          </ol>
        )}
        <p className={cn("border-t border-ink-100 px-4 py-2.5 text-[12px] text-ink-500")}>
          Your list goes with you to each new client. A purchase from it still needs your approval, like any other.
        </p>
      </CardBody>
    </Card>
  );
}

/** The approved list on the store. */
export function ApprovedList() {
  const list = useAtlasStore((s) => s.approvedList) ?? [];
  const save = useAtlasStore((s) => s.saveApprovedSecurity);
  const remove = useAtlasStore((s) => s.removeApprovedSecurity);
  return <ApprovedListView list={list} onSave={save} onRemove={remove} />;
}
