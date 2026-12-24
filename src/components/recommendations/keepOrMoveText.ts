import type { KeepOrMoveRow, KeepOrMoveSide, ModelKind } from "@/engines/keepOrMove";
import { formatCurrency } from "@/utils/formatting";

// The words and rounding of the Keep or move comparison, shared by its panel and the approval dialog
// (FINAL_UI_UX_POLISH_PLAN.md 8l), so the figures the advisor approves read exactly as the preview showed them.

export const pct = (n: number | null) => (n == null ? "N/A" : n < 0 ? `−${(-n).toFixed(1)}%` : `${n.toFixed(1)}%`);
export const money = (n: number, cur: string) => (n < 0 ? `−${formatCurrency(-n, cur)}` : formatCurrency(n, cur));

export function offModelText(side: KeepOrMoveSide, kind: ModelKind) {
  if (kind === "partial") return "not shown for a partial model";
  if (kind === "over") return "not shown: the targets total more than 100%";
  if (side.offModelUnavailable) return side.offModelUnavailable;
  return side.offModel == null ? "N/A" : `${side.offModel.toFixed(1)} percentage points`;
}

export function fundingText(id: "keep" | "move", side: KeepOrMoveSide, cur: string) {
  if (side.fundingStatus === "funded") return id === "keep" ? "Funding: nothing to fund." : "Funding: funded within each account's cash.";
  const problems = [
    ...side.shortfalls.map((s) => `${s.accountName} short ${formatCurrency(s.shortfall, cur)}.`),
    ...side.leftOut.map((u) => `Left out: ${u.reason}`),
    ...side.belowReserve.map((r) => `${r.accountName}'s eligible cash ends below its ${formatCurrency(r.reserve, r.currency ?? cur)} reserve${r.headroom == null ? "" : ` (${money(r.headroom, r.currency ?? cur)} headroom)`}.`),
  ];
  const unverified = side.unverifiedReasons.length > 0 ? [`Funding can't be verified: ${side.unverifiedReasons.join(" ")}`] : [];
  return [...problems, ...unverified].join(" ");
}

/** The model column: the target, a complete model's implied 0%, or a dash without one. */
export const targetText = (r: Pick<KeepOrMoveRow, "targetPct" | "impliedTarget">) => (r.targetPct == null ? "—" : r.impliedTarget ? `${pct(r.targetPct)} (implied)` : pct(r.targetPct));
