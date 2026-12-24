import Link from "next/link";
import { Scale } from "lucide-react";
import type { KeepOrMove, KeepOrMoveSide, ModelKind } from "@/engines/keepOrMove";
import { fundingText, money, offModelText, pct, targetText } from "@/components/recommendations/keepOrMoveText";
import { Button } from "@/components/ui/Button";

// Keep current or Move toward my model, side by side, from the Allocation desk's one evaluator with the same scope,
// targets and account funding rules (docs/roadmap/RECOMMENDATION_KEEP_OR_MOVE.md). Nothing is saved or approved here.

function Side({ id, title, side, cur, kind }: { id: "keep" | "move"; title: string; side: KeepOrMoveSide; cur: string; kind: ModelKind }) {
  return (
    <div className="rounded-md ring-1 ring-inset ring-ink-200 bg-white p-3 space-y-2" data-testid={`kom-${id}`} data-funded={side.funded ? "yes" : "no"} data-funding-status={side.fundingStatus}>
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
              <td className="text-right text-ink-500">{targetText(r)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="text-[12px] font-medium text-ink-900" data-testid={`kom-${id}-off-model`}>
        Off your model: {offModelText(side, kind)}
      </div>
      <div className="text-[12px] text-ink-700" data-testid={`kom-${id}-cash`}>
        Cash: {side.cash.map((c) => (id === "keep" ? `${c.accountName} ${money(c.before, cur)}` : `${c.accountName} ${money(c.before, cur)} → ${money(c.after, cur)}`)).join("; ") || "none in scope"}
      </div>
      <div className={side.funded ? "text-[12px] text-ink-700" : "text-[12px] font-medium text-warning-600"} data-testid={`kom-${id}-funding`}>
        {fundingText(id, side, cur)}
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
      {data.model.kind !== "complete" && (
        <p className="text-[12px] font-medium text-warning-600" data-testid="kom-model">
          {data.model.kind === "partial"
            ? `Partial model: targets cover ${data.model.targetSum.toFixed(1)}% of the scope. Classes without a target aren't compared, so the overall distance isn't shown.`
            : `Targets total ${data.model.targetSum.toFixed(1)}%, more than the whole scope, so the overall distance isn't shown.`}
        </p>
      )}
      <div className="grid gap-3 md:grid-cols-2">
        <Side id="keep" title="Keep current" side={data.keep} cur={cur} kind={data.model.kind} />
        <Side id="move" title="Move toward my model" side={data.move} cur={cur} kind={data.model.kind} />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="secondary" onClick={onKeepCurrent} data-testid="kom-keep-current">
          Keep current holdings
        </Button>
        <Link href="/engagement/proposal/allocation" className="text-[13px] font-medium text-navy-700 underline underline-offset-2" data-testid="kom-open-desk">
          Open the Allocation desk
        </Link>
        <span className="text-[12px] text-ink-600" data-testid="kom-approved-now">{approvedNow}</span>
      </div>
    </section>
  );
}
