"use client";

import * as React from "react";
import Link from "next/link";
import { AlertTriangle, CheckCircle2, FileText, RotateCcw, UploadCloud } from "lucide-react";
import type { Holding } from "@/domain/types";
import { useProto } from "@/prototype/store";
import { deskOf } from "@/prototype/engine";
import { costBasisStatus, parseCostBasisInput } from "@/engines/taxFacts";
import { DISCREPANCY, IRA, STATEMENTS, STATEMENT_DAY } from "@/prototype/okafor";
import Shell, { StageHead } from "./Shell";
import { Btn, CLASS_LABEL, classColor, Pill, Seg, StatusLine, pct, usd } from "./ui";

const TAX_OPTIONS = [
  { value: "taxable" as const, label: "Taxable" },
  { value: "tax_deferred" as const, label: "Tax-deferred" },
  { value: "tax_exempt" as const, label: "Tax-free" },
  { value: "unknown" as const, label: "Unknown" },
];

function Upload() {
  const s = useProto();
  const reading = s.imports.status === "reading";
  const steps = ["Reading pages", "Finding accounts and holdings", "Checking totals against each statement"];
  const at = s.imports.progress < 40 ? 0 : s.imports.progress < 80 ? 1 : 2;
  return (
    <section id="upload" className="panel panel-pad scroll-mt-6" aria-labelledby="upload-h">
      <h2 id="upload-h" className="display text-[24px]">
        Upload statements
      </h2>
      <p className="mt-1 muted text-[14.5px]">PDF statements from any custodian. Stratovell reads each one and checks it adds up.</p>
      <div className="mt-5 rounded-[10px] border-2 border-dashed p-5" style={{ borderColor: "var(--rule)", background: "#fafbfc" }}>
        <ul className="flex flex-col gap-2">
          {STATEMENTS.map((f) => (
            <li key={f.id} className="flex items-center gap-3 text-[14px]">
              <FileText size={18} className="shrink-0" style={{ color: "var(--navy)" }} aria-hidden />
              <span className="min-w-0 flex-1 truncate">{f.fileName}</span>
              <span className="muted num">{f.pages} pages</span>
            </li>
          ))}
        </ul>
        <p className="mt-3 text-[13px] faint">Two fictional Harborview statements are ready to upload in this prototype.</p>
      </div>
      {reading && (
        <div className="mt-5" role="status" aria-live="polite">
          <div className="h-1.5 w-full overflow-hidden rounded-full" style={{ background: "var(--rule-2)" }}>
            <div className="h-full rounded-full transition-[width] duration-500" style={{ width: `${s.imports.progress}%`, background: "var(--navy)" }} />
          </div>
          <ol className="mt-3 flex flex-col gap-1.5 text-[14px]">
            {steps.map((t, i) => (
              <li key={t} className={i < at ? "muted" : i === at ? "font-semibold" : "faint"}>
                {i < at ? "✓ " : ""}
                {t}
              </li>
            ))}
          </ol>
        </div>
      )}
      {s.imports.status === "failed" && (
        <div className="mt-5">
          <StatusLine tone="err">{s.imports.error}</StatusLine>
        </div>
      )}
      <div className="mt-5 flex flex-wrap items-center gap-3">
        <Btn size="lg" onClick={() => void s.uploadStatements()} loading={reading} data-testid="upload-statements">
          {s.imports.status === "failed" ? <RotateCcw size={17} aria-hidden /> : <UploadCloud size={18} aria-hidden />}
          {reading ? "Reading statements" : s.imports.status === "failed" ? "Try again" : "Upload 2 statements"}
        </Btn>
      </div>
    </section>
  );
}

function AllocationBar({ rows, total }: { rows: { assetClass: string; current: number }[]; total: number }) {
  return (
    <div>
      <div className="flex h-3 w-full overflow-hidden rounded-full" role="img" aria-label={rows.map((r) => `${CLASS_LABEL[r.assetClass] ?? r.assetClass} ${pct((r.current / total) * 100)}`).join(", ")}>
        {rows.map((r) => (
          <div key={r.assetClass} className="grow h-full" style={{ width: `${(r.current / total) * 100}%`, background: classColor(r.assetClass) }} />
        ))}
      </div>
      <ul className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-[14px]">
        {rows.map((r) => (
          <li key={r.assetClass} className="flex items-center gap-2">
            <span className="h-2.5 w-2.5 rounded-sm" style={{ background: classColor(r.assetClass) }} aria-hidden />
            {CLASS_LABEL[r.assetClass] ?? r.assetClass}
            <span className="num font-semibold">{pct((r.current / total) * 100)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Discrepancy() {
  const s = useProto();
  if (s.discrepancy !== "open") {
    return (
      <div className="flex flex-wrap items-center gap-2 text-[14px]">
        <CheckCircle2 size={16} style={{ color: "var(--pine)" }} aria-hidden />
        <span>
          Rollover IRA reconciles: pending dividend of {usd(DISCREPANCY.amount)} {s.discrepancy === "added" ? "added as cash" : "left out and noted on the import"}.
        </span>
        <button className="btn btn-quiet btn-sm" onClick={() => useProto.setState({ discrepancy: "open" })}>
          Change
        </button>
      </div>
    );
  }
  const ira = STATEMENTS.find((x) => x.accountId === IRA)!;
  return (
    <section id="discrepancy" className="rounded-[10px] border p-5 scroll-mt-6 arrive" style={{ borderColor: "#ecd9ae", background: "var(--amber-soft)" }} aria-labelledby="disc-h">
      <div className="flex items-start gap-3">
        <AlertTriangle size={20} className="mt-0.5 shrink-0" style={{ color: "var(--amber)" }} aria-hidden />
        <div className="min-w-0 flex-1">
          <h3 id="disc-h" className="font-semibold">
            Rollover IRA is {usd(DISCREPANCY.amount)} short of its statement total
          </h3>
          <dl className="mt-3 grid max-w-[420px] grid-cols-[1fr_auto] gap-x-6 gap-y-1 text-[14px]">
            <dt>Statement total</dt>
            <dd className="num text-right">{usd(ira.printedTotal)}</dd>
            <dt>Holdings found</dt>
            <dd className="num text-right">{usd(ira.printedTotal - DISCREPANCY.amount)}</dd>
            <dt className="font-semibold">Difference</dt>
            <dd className="num text-right font-semibold">{usd(DISCREPANCY.amount)}</dd>
          </dl>
          <p className="mt-3 text-[14px]">
            Page {DISCREPANCY.page} lists &ldquo;{DISCREPANCY.printed}&rdquo; outside the positions.
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <Btn onClick={() => s.resolveDiscrepancy("added")} data-testid="disc-add">
              Add it as IRA cash
            </Btn>
            <Btn variant="secondary" onClick={() => s.resolveDiscrepancy("excluded")}>
              Leave it out
            </Btn>
          </div>
        </div>
      </div>
    </section>
  );
}

export function CostBasisCell({ h, taxable }: { h: Holding; taxable: boolean }) {
  const setCostBasis = useProto((s) => s.setCostBasis);
  const st = costBasisStatus(h);
  const [text, setText] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  if (h.assetClass === "cash") return <span className="faint">—</span>;
  if (!taxable) return <span className="faint" title="Not needed in a tax-deferred account">Not needed</span>;
  if (st.status === "recorded") return <span className="num">{usd(st.amount)}</span>;
  if (st.status === "unknown")
    return (
      <span className="inline-flex items-center gap-1">
        <span className="muted">Unknown</span>
        <button className="btn btn-quiet btn-sm" onClick={() => useProto.setState((x) => ({ ws: { ...x.ws, holdings: x.ws.holdings.map((y) => (y.id === h.id ? { ...y, costBasisUnknown: undefined } : y)) } }))}>
          Enter
        </button>
      </span>
    );
  return (
    <span className="inline-flex flex-wrap items-center justify-end gap-1">
      <input
        className={`input h-8 w-[110px] text-right num ${error ? "input-warn" : ""}`}
        aria-label={`Cost basis for ${h.assetName}`}
        placeholder="Amount"
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setError(null);
        }}
        onKeyDown={(e) => {
          if (e.key !== "Enter") return;
          const n = parseCostBasisInput(text);
          if (n == null) setError("Enter an amount");
          else setCostBasis(h.id, n);
        }}
        onBlur={() => {
          if (!text.trim()) return;
          const n = parseCostBasisInput(text);
          if (n == null) setError("Enter an amount");
          else setCostBasis(h.id, n);
        }}
      />
      <button className="btn btn-quiet btn-sm" onClick={() => setCostBasis(h.id, "unknown")}>
        Unknown
      </button>
      {error && <span className="w-full text-right text-[12px]" style={{ color: "var(--brick)" }}>{error}</span>}
    </span>
  );
}

function Accounts() {
  const s = useProto();
  const desk = deskOf(s.ws);
  const total = desk.totals.current;
  return (
    <div className="flex flex-col gap-5">
      {s.ws.accounts.map((a) => {
        const holdings = s.ws.holdings.filter((h) => h.accountId === a.id).sort((x, y) => y.nativeMarketValue - x.nativeMarketValue);
        const sum = holdings.reduce((n, h) => n + h.nativeMarketValue, 0);
        const tax = a.taxTreatment?.value ?? null;
        const taxable = tax === "taxable" || (tax == null && a.type === "brokerage");
        return (
          <section key={a.id} className="panel" aria-labelledby={`acct-${a.id}`}>
            <div className="flex flex-wrap items-start justify-between gap-4 p-5">
              <div>
                <h3 id={`acct-${a.id}`} className="display text-[21px] leading-tight">
                  {a.name}
                </h3>
                <div className="mt-1 text-[13.5px] muted">
                  Harborview Securities, {a.accountNumberMasked}, {holdings.length} holdings
                </div>
              </div>
              <div className="text-right">
                <div className="display num text-[24px]">{usd(sum)}</div>
                <div className="text-[13px] muted num">{pct((sum / total) * 100)} of household</div>
              </div>
            </div>
            <div className="rule-t flex flex-wrap items-center gap-3 px-5 py-3">
              <span className="text-[13.5px] font-semibold">Tax treatment</span>
              <Seg label={`Tax treatment for ${a.name}`} value={tax} options={TAX_OPTIONS} onChange={(v) => s.setTax(a.id, v)} />
              {!tax && <span className="text-[13px] muted">{a.type === "brokerage" ? "Statement: individual brokerage" : "Statement: Traditional IRA"}</span>}
            </div>
            <div className="rule-t overflow-x-auto">
              <table className="fin min-w-[620px]">
                <thead>
                  <tr>
                    <th>Holding</th>
                    <th>Class</th>
                    <th className="r">Value</th>
                    <th className="r">Of household</th>
                    <th className="r">Cost basis</th>
                  </tr>
                </thead>
                <tbody>
                  {holdings.map((h) => {
                    const share = (h.nativeMarketValue / total) * 100;
                    return (
                      <tr key={h.id}>
                        <td>
                          <div className="font-medium">{h.assetName}</div>
                          {h.identifier?.value && <div className="text-[12.5px] faint">{h.identifier.value}</div>}
                        </td>
                        <td>
                          <span className="inline-flex items-center gap-2">
                            <span className="h-2 w-2 rounded-sm" style={{ background: classColor(h.assetClass) }} aria-hidden />
                            {CLASS_LABEL[h.assetClass]}
                          </span>
                        </td>
                        <td className="r">{usd(h.nativeMarketValue)}</td>
                        <td className="r">
                          <span style={share >= 12 ? { color: "var(--amber)", fontWeight: 600 } : undefined}>{pct(share)}</span>
                        </td>
                        <td className="r">
                          <CostBasisCell h={h} taxable={taxable} />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        );
      })}
    </div>
  );
}

function Overview() {
  const s = useProto();
  const desk = deskOf(s.ws);
  const total = desk.totals.current;
  const rows = [...desk.rows].filter((r) => r.current > 0).sort((a, b) => b.current - a.current);
  const top = [...s.ws.holdings].sort((a, b) => b.nativeMarketValue - a.nativeMarketValue).slice(0, 3);
  const topShare = top.reduce((n, h) => n + h.nativeMarketValue, 0) / total;
  return (
    <section className="panel panel-pad" aria-label="Household overview">
      <div className="grid gap-6 md:grid-cols-[auto_1fr] md:items-center md:gap-10">
        <div>
          <div className="text-[13px] muted">Household assets on {new Date(STATEMENT_DAY).toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "UTC" })}</div>
          <div className="display num mt-1 text-[44px] leading-none" data-testid="household-total">
            {usd(total)}
          </div>
          <div className="mt-2 text-[13.5px] muted">2 accounts, from 2 statements</div>
        </div>
        <div>
          <AllocationBar rows={rows} total={total} />
          <p className="mt-4 text-[14.5px]">
            <span className="font-semibold">Concentration:</span> {top.map((h) => h.identifier?.value ?? h.assetName).join(", ")} are {pct(topShare * 100, 0)} of the household.
          </p>
        </div>
      </div>
    </section>
  );
}

export default function PortfolioStage() {
  const s = useProto();
  const done = s.imports.status === "done";
  const unknownTax = s.ws.accounts.filter((a) => !a.taxTreatment).length;
  return (
    <Shell stage="portfolio">
      <StageHead title="Portfolio" sub={done ? "Check what Stratovell read from the statements, then confirm it." : "Start with the prospect's statements."} aside={done && s.holdingsConfirmed ? <Pill tone="ok">Holdings confirmed</Pill> : undefined} />
      {!done ? (
        <Upload />
      ) : (
        <div className="flex flex-col gap-6">
          <Overview />
          <Discrepancy />
          <Accounts />
          <section id="confirm" className="panel panel-pad scroll-mt-6" aria-labelledby="confirm-h">
            {s.holdingsConfirmed ? (
              <div className="flex flex-wrap items-center justify-between gap-4">
                <StatusLine tone="ok">
                  <span id="confirm-h">12 holdings confirmed against the statements.</span>
                </StatusLine>
                <Link href="/prototype/okafor/client#discovery" className="btn btn-primary no-underline" data-testid="to-client">
                  Continue to discovery
                </Link>
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h2 id="confirm-h" className="font-semibold">
                    Confirm the holdings match the statements
                  </h2>
                  <p className="text-[14px] muted">
                    {s.discrepancy === "open" ? "Resolve the IRA difference first." : unknownTax ? `Tax treatment isn't set on ${unknownTax} account${unknownTax === 1 ? "" : "s"}; you can confirm and set it later.` : "Values, classes and tax facts look complete."}
                  </p>
                </div>
                <Btn disabled={s.discrepancy === "open"} onClick={s.confirmHoldings} data-testid="confirm-holdings">
                  Confirm holdings
                </Btn>
              </div>
            )}
          </section>
        </div>
      )}
    </Shell>
  );
}
