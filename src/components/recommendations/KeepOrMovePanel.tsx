import Link from "next/link";
import { Scale } from "lucide-react";
import type { KeepOrMove, KeepOrMoveSide } from "@/engines/keepOrMove";
import { formatCurrency } from "@/utils/formatting";
import { Button } from "@/components/ui/Button";

// Keep current or Move toward my model, side by side, from the Allocation desk's one evaluator with the same scope,
// targets and account funding rules (docs/roadmap/RECOMMENDATION_KEEP_OR_MOVE.md). Nothing is saved or approved here.

const pct = (n: number | null) => (n == null ? "N/A" : n < 0 ? `−${(-n).toFixed(1)}%` : `${n.toFixed(1)}%`);
const money = (n: number, cur: string) => (n < 0 ? `−${formatCurrency(-n, cur)}` : formatCurrency(n, cur));

function Side({ id, title, side, cur }: { id: "keep" | "move"; title: string; side: KeepOrMoveSide; cur: string }) {
  return (
    <div className="rounded-md ring-1 ring-inset ring-ink-200 bg-white p-3 space-y-2" data-testid={`kom-${id}`} data-funded={side.funded ? "yes" : "no"}>
      <div className="text-[13px] font-semibold text-ink-900">{title}</div>
      <div className="text-[12px] text-ink-600" data-testid={`kom-${id}-actions`}>
        {side.actions.length === 0 ? "No actions." : `${side.actions.length} action${side.actions.length === 1 ? "" : "s"}: ${side.actions.map((a) => a.title).join("; ")}`}
      </div>
      <table className="w-full text-[12px] tabular">
        <thead>
          <tr className="text-2xs uppercase tracking-wider text-ink-500">
            <th className="text-left font-medium">Asset class</th>
            <th className="text-right font-medium">Weight</th>
            <th className="text-right font-medium">Model</th>
          </tr>
        </thead>
        <tbody>
          {side.rows.map((r) => (
            <tr key={r.assetClass} data-testid={`kom-${id}-row`}>
              <td>{r.label}</td>
              <td className="text-right">{pct(r.pct)}</td>
              <td className="text-right text-ink-500">{r.targetPct == null ? "—" : pct(r.targetPct)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="text-[12px] font-medium text-ink-900" data-testid={`kom-${id}-off-model`}>
        Off your model: {side.offModel == null ? "N/A" : `${side.offModel.toFixed(1)} percentage points`}
      </div>
      <div className="text-[12px] text-ink-700" data-testid={`kom-${id}-cash`}>
        Cash: {side.cash.map((c) => (id === "keep" ? `${c.accountName} ${money(c.before, cur)}` : `${c.accountName} ${money(c.before, cur)} → ${money(c.after, cur)}`)).join("; ") || "none in scope"}
      </div>
      <div className={side.funded ? "text-[12px] text-ink-700" : "text-[12px] font-medium text-warning-600"} data-testid={`kom-${id}-funding`}>
        {side.funded
          ? id === "keep"
            ? "Funding: nothing to fund."
            : "Funding: funded within each account's cash."
          : [
              ...side.shortfalls.map((s) => `${s.accountName} short ${formatCurrency(s.shortfall, cur)}.`),
              ...side.leftOut.map((u) => `Left out: ${u.reason}`),
              ...side.belowReserve.map((r) => `${r.accountName}'s eligible cash ends below its ${formatCurrency(r.reserve, r.currency ?? cur)} reserve${r.headroom == null ? "" : ` (${money(r.headroom, r.currency ?? cur)} headroom)`}.`),
            ].join(" ")}
      </div>
    </div>
  );
}

export function KeepOrMovePanel({ data, approvedNow, onKeepCurrent }: { data: KeepOrMove; approvedNow: string; onKeepCurrent: () => void }) {
  if (!data.hasModel) return null;
  const cur = data.reportingCurrency;
  return (
    <section aria-label="Keep current or move toward your model" className="mb-5 rounded-lg ring-1 ring-inset ring-navy-200 bg-navy-50/40 p-4 space-y-3" data-testid="keep-or-move">
      <div className="flex items-center gap-1.5 text-[14px] font-semibold text-ink-900">
        <Scale className="h-4 w-4 text-navy-600" /> Keep current or move toward your model
      </div>
      <p className="text-[12px] text-ink-600" data-testid="kom-scope">
        Same scope and funding rules on both sides: {data.scope.accounts.map((a) => a.name).join(", ") || "no accounts"}
        {data.scope.chosen ? "" : " (every account; no scope chosen yet)"}. Model and actions from the working draft “{data.draftName}”. Simulated; nothing is saved or approved here.
      </p>
      <div className="grid gap-3 md:grid-cols-2">
        <Side id="keep" title="Keep current" side={data.keep} cur={cur} />
        <Side id="move" title="Move toward my model" side={data.move} cur={cur} />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="secondary" onClick={onKeepCurrent} data-testid="kom-keep-current">
          Keep current holdings
        </Button>
        <Link href="/allocation-desk" className="text-[13px] font-medium text-navy-700 underline underline-offset-2" data-testid="kom-open-desk">
          Open the Allocation desk
        </Link>
        <span className="text-[12px] text-ink-600" data-testid="kom-approved-now">{approvedNow}</span>
      </div>
    </section>
  );
}
