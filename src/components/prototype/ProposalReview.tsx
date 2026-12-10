"use client";

import * as React from "react";
import Link from "next/link";
import { AlertTriangle, CheckCircle2, ChevronDown } from "lucide-react";
import type { Recommendation } from "@/domain/types";
import { deskOf, mixOf, PROPOSED_LIMITS, TODAY_RECORD_LIMIT, type GroupDef } from "@/prototype/engine";
import { useProto, type Proto, proposalStale } from "@/prototype/store";
import { Btn, CLASS_LABEL, classColor, Pill, StatusLine, pct, usd } from "./ui";

const CLASSES = ["equity", "fixed_income", "cash"];

export function Ribbon({ label, weights, strong }: { label: string; weights: Record<string, number>; strong?: boolean }) {
  const total = Object.values(weights).reduce((a, b) => a + b, 0) || 1;
  return (
    <div className="grid grid-cols-[112px_1fr] items-center gap-3 sm:grid-cols-[150px_1fr]">
      <div className={`text-[14px] ${strong ? "font-semibold" : "muted"}`}>{label}</div>
      <div className="flex h-9 w-full overflow-hidden rounded-md" role="img" aria-label={`${label}: ${CLASSES.map((c) => `${CLASS_LABEL[c]} ${pct(weights[c] ?? 0)}`).join(", ")}`}>
        {CLASSES.map((c) => {
          const w = ((weights[c] ?? 0) / total) * 100;
          return (
            <div key={c} className="grow flex h-full items-center overflow-hidden px-2 text-[12.5px] font-semibold num" style={{ width: `${w}%`, background: classColor(c), color: c === "cash" ? "var(--ink)" : "#fff", transition: "width 400ms ease" }}>
              {w >= 7 ? pct(weights[c] ?? 0, 0) : ""}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** Current, after the selected trades (engine result) and Claude's target, as three comparable ribbons. */
export function MixCompare({ s, legs }: { s: Proto; legs: Recommendation[] }) {
  const strategy = s.proposal.strategy!.allocationStrategy!;
  const mix = mixOf(s.ws, legs, strategy.proposedWeights);
  const by = (k: "currentPct" | "resultPct" | "proposedPct") => Object.fromEntries(mix.rows.map((r) => [r.assetClass, (r[k] as number | null) ?? 0]));
  return (
    <div className="flex flex-col gap-3">
      <Ribbon label="Today" weights={by("currentPct")} />
      <Ribbon label="After these trades" weights={by("resultPct")} strong />
      <Ribbon label="Claude's target" weights={by("proposedPct")} />
      <div className="mt-2 overflow-x-auto">
        <table className="fin min-w-[520px]">
          <thead>
            <tr>
              <th>Asset class</th>
              <th className="r">Today</th>
              <th className="r">After trades</th>
              <th className="r">Target</th>
              <th className="r">Still to move</th>
            </tr>
          </thead>
          <tbody>
            {mix.rows.map((r) => (
              <tr key={r.assetClass}>
                <td>
                  <span className="inline-flex items-center gap-2">
                    <span className="h-2.5 w-2.5 rounded-sm" style={{ background: classColor(r.assetClass) }} aria-hidden />
                    {CLASS_LABEL[r.assetClass] ?? r.label}
                  </span>
                </td>
                <td className="r">{pct(r.currentPct)}</td>
                <td className="r font-semibold">{pct(r.resultPct)}</td>
                <td className="r">{pct(r.proposedPct)}</td>
                <td className="r" style={{ color: Math.abs(r.gapPts ?? 0) >= 1 ? "var(--amber)" : "var(--slate)" }}>
                  {r.gapPts == null || Math.abs(r.gapPts) < 0.5 ? "—" : `${r.gapPts > 0 ? "+" : ""}${r.gapPts.toFixed(1)} pts`}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {mix.problems.length > 0 && <StatusLine tone="err">{mix.problems.join(" ")}</StatusLine>}
    </div>
  );
}

function LegAmount({ value, onSave, label }: { value: number; onSave: (n: number) => void; label: string }) {
  const [text, setText] = React.useState(value.toLocaleString("en-US"));
  React.useEffect(() => setText(value.toLocaleString("en-US")), [value]);
  const commit = () => {
    const n = Number(text.replace(/[,$\s]/g, ""));
    if (Number.isFinite(n) && n > 0 && n !== value) onSave(Math.round(n));
    else setText(value.toLocaleString("en-US"));
  };
  return (
    <span className="inline-flex items-center gap-1">
      <span className="muted">$</span>
      <input className="input h-8 w-[112px] text-right num" value={text} aria-label={label} onChange={(e) => setText(e.target.value)} onBlur={commit} onKeyDown={(e) => e.key === "Enter" && commit()} />
    </span>
  );
}

function Group({ s, g, i }: { s: Proto; g: GroupDef; i: number }) {
  const included = !s.excluded.includes(g.id);
  const approved = !!s.proposal.approvedAt;
  const holding = (id: string) => s.ws.holdings.find((h) => h.id === id)!;
  const account = s.ws.accounts.find((a) => a.id === holding(g.legs[0].holdingId).accountId)!;
  const sold = g.legs.filter((l) => l.change === "reduce").reduce((n, l) => n + l.amount, 0);
  const bought = g.legs.filter((l) => l.change === "increase").reduce((n, l) => n + l.amount, 0);
  return (
    <section className="panel" aria-labelledby={`g-${g.id}`} style={!included ? { opacity: 0.6 } : undefined}>
      <div className="flex flex-wrap items-start justify-between gap-3 p-5">
        <div className="min-w-0">
          <div className="text-[13px] muted">
            Trade group {i + 1}, {account.name}
          </div>
          <h3 id={`g-${g.id}`} className="mt-0.5 font-semibold text-[16px]">
            {g.title}
          </h3>
          <p className="mt-1 max-w-[64ch] text-[14px] muted">{g.rationale}</p>
        </div>
        {!approved && (
          <label className="flex items-center gap-2 text-[14px]">
            <input type="checkbox" checked={included} onChange={(e) => s.setGroupIncluded(g.id, e.target.checked)} />
            Include
          </label>
        )}
      </div>
      <div className="rule-t overflow-x-auto">
        <table className="fin sm:min-w-[560px]">
          <thead>
            <tr>
              <th>Holding</th>
              <th className="hidden sm:table-cell">Action</th>
              <th className="r">Amount</th>
              <th className="r hidden sm:table-cell">Value after</th>
            </tr>
          </thead>
          <tbody>
            {g.legs.map((l, li) => {
              const h = holding(l.holdingId);
              const after = h.nativeMarketValue + (l.change === "reduce" ? -l.amount : l.amount);
              return (
                <tr key={li}>
                  <td className="font-medium">
                    {h.assetName}
                    <span className="block text-[12.5px] font-semibold sm:hidden" style={{ color: l.change === "reduce" ? "var(--brick)" : "var(--pine)" }}>
                      {l.change === "reduce" ? "Sell" : "Buy"}
                    </span>
                  </td>
                  <td className="hidden sm:table-cell">
                    <span style={{ color: l.change === "reduce" ? "var(--brick)" : "var(--pine)" }} className="font-semibold">
                      {l.change === "reduce" ? "Sell" : "Buy"}
                    </span>
                  </td>
                  <td className="r">{approved ? usd(l.amount) : <LegAmount value={l.amount} label={`Amount to ${l.change === "reduce" ? "sell" : "buy"} for ${h.assetName}`} onSave={(n) => s.editLeg(g.id, li, n)} />}</td>
                  <td className="r hidden sm:table-cell">{usd(after)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="rule-t px-5 py-3">
        {g.problem ? (
          <StatusLine tone="err">
            <span data-testid="group-problem">{g.problem}</span>
          </StatusLine>
        ) : (
          <StatusLine tone="ok">
            Funded in this account: sells {usd(sold)}, buys {usd(bought)}
            {sold > bought ? `, ${usd(sold - bought)} to cash` : ""}.
          </StatusLine>
        )}
      </div>
    </section>
  );
}

function HoldingsCompare({ s, legs }: { s: Proto; legs: Recommendation[] }) {
  const [open, setOpen] = React.useState(false);
  const desk = deskOf(s.ws, legs);
  const rows = desk.positions.filter((p) => p.current != null).sort((a, b) => (b.current ?? 0) - (a.current ?? 0));
  const total = desk.totals.current;
  const shown = open ? rows : rows.slice(0, 6);
  return (
    <section className="panel" aria-labelledby="hc-h">
      <h3 id="hc-h" className="px-5 pt-5 font-semibold">
        Holdings, current and proposed
      </h3>
      <div className="mt-3 overflow-x-auto">
        <table className="fin min-w-[620px]">
          <thead>
            <tr>
              <th>Holding</th>
              <th className="r">Current</th>
              <th className="r">Proposed</th>
              <th className="r">Change</th>
              <th className="r">Of household</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((p) => {
              const change = (p.proposed ?? 0) - (p.current ?? 0);
              const before = ((p.current ?? 0) / total) * 100;
              const after = ((p.proposed ?? 0) / total) * 100;
              return (
                <tr key={p.id}>
                  <td>
                    <div className="font-medium">{p.name}</div>
                    <div className="text-[12.5px] faint">{p.accountName}</div>
                  </td>
                  <td className="r">{usd(p.current)}</td>
                  <td className="r">{usd(p.proposed)}</td>
                  <td className="r" style={{ color: change < -0.5 ? "var(--brick)" : change > 0.5 ? "var(--pine)" : "var(--slate-2)" }}>
                    {Math.abs(change) < 0.5 ? "—" : usd(change, { signed: true })}
                  </td>
                  <td className="r">
                    <span className="muted">{pct(before)}</span> <span className="faint">to</span>{" "}
                    <span style={after >= 12 ? { color: "var(--amber)", fontWeight: 600 } : { fontWeight: 600 }}>{pct(after)}</span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {rows.length > 6 && (
        <div className="rule-t px-5 py-2">
          <button className="btn btn-quiet btn-sm" onClick={() => setOpen(!open)} aria-expanded={open}>
            <ChevronDown size={15} style={{ transform: open ? "rotate(180deg)" : undefined }} aria-hidden />
            {open ? "Show fewer" : `Show all ${rows.length}`}
          </button>
        </div>
      )}
    </section>
  );
}

export default function Review({ s }: { s: Proto }) {
  const strategy = s.proposal.strategy!;
  const a = strategy.allocationStrategy!;
  const groups = s.proposal.groups;
  const included = groups.filter((g) => !s.excluded.includes(g.id) && !g.problem);
  const legs = included.flatMap((g) => g.legRecs);
  const approved = !!s.proposal.approvedAt;
  const blocked = groups.some((g) => !s.excluded.includes(g.id) && g.problem);
  const stale = proposalStale(s);
  // Once approved, the legs are in the workspace: the evaluator already applies them.
  const viewLegs = approved ? [] : legs;
  return (
    <div id="review" className="flex flex-col gap-5 scroll-mt-6">
      <section className="panel panel-pad arrive" aria-labelledby="dec-h">
        <div className="flex flex-wrap items-center gap-2">
          {approved ? stale ? <Pill>Approved before the change</Pill> : <Pill tone="ok">Approved</Pill> : <Pill tone="info">{s.proposal.editedAt ? "Awaiting advisor approval" : "Draft ready for review"}</Pill>}
          <span className="text-[13px] muted">From Claude, checked by Stratovell</span>
          <span className="prototype-tag">Prototype data</span>
        </div>
        <h2 id="dec-h" className="display mt-3 text-[28px] leading-tight">
          {strategy.title}
        </h2>
        <p className="mt-2 max-w-[68ch] text-[15px]">{strategy.rationale}</p>
        <details className="mt-4">
          <summary className="cursor-pointer text-[14px] font-semibold" style={{ color: "var(--navy)" }}>
            Why, in the clients&rsquo; words
          </summary>
          <dl className="mt-3 flex flex-col gap-3 text-[14px]">
            {(a.clientBasis ?? []).map((b) => (
              <div key={b.question} className="grid gap-1 sm:grid-cols-[220px_1fr] sm:gap-4">
                <dt className="muted">{b.said}</dt>
                <dd>{b.supports}</dd>
              </div>
            ))}
            {a.alternative && (
              <div className="grid gap-1 sm:grid-cols-[220px_1fr] sm:gap-4">
                <dt className="muted">Alternative considered</dt>
                <dd>{a.alternative.summary}</dd>
              </div>
            )}
          </dl>
        </details>
      </section>

      <section className="panel panel-pad" aria-labelledby="mix-h">
        <h3 id="mix-h" className="font-semibold">
          Allocation
        </h3>
        <div className="mt-4">
          <MixCompare s={s} legs={viewLegs} />
        </div>
      </section>

      {s.claude.limitNote && (
        <div className="flex items-start gap-3 rounded-[10px] border p-4 text-[14px]" style={{ borderColor: "#ecd9ae", background: "var(--amber-soft)" }} role="note">
          <AlertTriangle size={18} className="mt-0.5 shrink-0" style={{ color: "var(--amber)" }} aria-hidden />
          <div>
            <div className="font-semibold">Plan cut to fit today&rsquo;s limit</div>
            <p className="mt-0.5">
              {s.claude.limitNote} Today a decision carries {TODAY_RECORD_LIMIT} records (the strategy and {TODAY_RECORD_LIMIT - 1} trades). The proposed limit is {PROPOSED_LIMITS.groups} groups of up to {PROPOSED_LIMITS.legsPerGroup} trades.
            </p>
          </div>
        </div>
      )}

      {groups.map((g, i) => (
        <Group key={g.id} s={s} g={g} i={i} />
      ))}

      <HoldingsCompare s={s} legs={viewLegs} />

      <details className="panel panel-pad text-[14px]">
        <summary className="cursor-pointer font-semibold">How Stratovell checked this</summary>
        <ul className="mt-3 flex flex-col gap-1.5">
          {s.claude.trace.map((t, i) => (
            <li key={i} className="flex gap-2">
              <span style={{ color: t.ok ? "var(--pine)" : "var(--brick)" }}>{t.ok ? "Passed" : "Refused"}</span>
              <code className="text-[13px]">{t.tool}</code>
              <span className="muted">{t.ok ? "" : t.note}</span>
            </li>
          ))}
          <li className="muted">Every trade group was checked for eligibility, one account, and funding from its own sales.</li>
        </ul>
      </details>

      <section className="panel panel-pad" aria-labelledby="approve-h">
        {approved && stale ? (
          <StatusLine tone="warn">
            <span id="approve-h">Approved before the facts changed. Share the change with Claude or re-review it above.</span>
          </StatusLine>
        ) : approved ? (
          <div className="flex flex-wrap items-center justify-between gap-4">
            <StatusLine tone="ok">
              <span id="approve-h">Approved. The strategy and {included.length} trade group{included.length === 1 ? "" : "s"} are in the proposal.</span>
            </StatusLine>
            <Link href="/prototype/okafor/deliver#deliver" className="btn btn-primary no-underline" data-testid="to-deliver">
              Continue to delivery
            </Link>
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h3 id="approve-h" className="font-semibold">
                Approve the proposal
              </h3>
              <p className="text-[14px] muted">
                {blocked ? "A trade group can't be funded as edited. Change its amounts or leave it out." : `The strategy and ${included.length} trade group${included.length === 1 ? "" : "s"} go into the client proposal.`}
              </p>
            </div>
            <Btn size="lg" disabled={blocked || !s.proposal.strategy} onClick={s.approve} data-testid="approve">
              <CheckCircle2 size={18} aria-hidden />
              Approve proposal
            </Btn>
          </div>
        )}
      </section>
    </div>
  );
}
