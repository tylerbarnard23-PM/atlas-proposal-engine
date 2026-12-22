import * as React from "react";
import type { GroupPaper } from "@/engines/groupPaper";
import { cn } from "@/utils/cn";

// PR 7's group working paper, shared by Claude's draft card (Prepare) and the trade-group cards on Recommendations
// (final polish P1). Display only: every figure comes from groupPaper, the shared engines' result.

const pct = (n: number | null) => (n == null ? "—" : `${n.toFixed(1)}%`);
const signedPts = (n: number) => `${n > 0 ? "+" : n < 0 ? "\u2212" : ""}${Math.abs(n).toFixed(1)} pp`;
const DIMENSION_LABEL = { industry: "Industry", geography: "Geography", currency: "Currency" } as const;

/**
 * PR 7: one group as the advisor's working paper, in words: its own before and after, the exposure and largest
 * holding it moves, the cash it uses, the tax facts a sale turns on, the trade-off, what's still open and the
 * restriction check. Every figure is the shared engines'; nothing is estimated.
 */
export function WorkingPaper({ paper, money, tradeOff, open, judgment }: { paper: GroupPaper; money: (n: number | null) => string; tradeOff: string | null; open: React.ReactNode; judgment: string }) {
  const moved = paper.mix.filter((r) => Math.abs(r.deltaPts) >= 0.05);
  const exposure = paper.exposure.filter((d) => d.moved.length > 0);
  const tax = paper.legs.flatMap((l) => l.tax.map((t) => t.text));
  const sells = paper.legs.some((l) => l.change === "reduce");
  const restrictions = paper.legs.filter((l) => l.restriction);
  const pctOr = (n: number | null) => (n == null ? "none" : pct(n));
  const Row = ({ k, testid, tone, children }: { k: string; testid: string; tone?: "warn" | "bad"; children: React.ReactNode }) => (
    <>
      <dt className={cn("font-medium", tone === "bad" ? "text-negative-700" : tone === "warn" ? "text-warning-700" : "text-ink-800")}>{k}</dt>
      <dd className="min-w-0 text-ink-700" data-testid={testid}>
        {children}
      </dd>
    </>
  );
  return (
    <dl className="mt-2 grid gap-x-3 gap-y-1 border-t border-ink-100 pt-2 text-[13px] sm:grid-cols-[8rem_1fr]" data-testid="group-paper">
      {restrictions.length > 0 && (
        <Row k={paper.restriction === "blocked" ? "Restricted" : "Restriction check"} testid="group-restriction" tone={paper.restriction === "blocked" ? "bad" : "warn"}>
          <ul className="space-y-0.5">
            {restrictions.map((l) => (
              <li key={l.id}>{l.restriction!.text}</li>
            ))}
          </ul>
        </Row>
      )}
      <Row k="This group alone" testid="group-before-after">
        {moved.length === 0 ? (
          "No asset class moves."
        ) : (
          <ul className="tabular">
            {moved.map((r) => (
              <li key={r.assetClass}>
                {r.label} {pct(r.beforePct)} → {pct(r.afterPct)} <span className={cn(r.deltaPts > 0 ? "text-positive-700" : "text-ink-600")}>{signedPts(r.deltaPts)}</span>
              </li>
            ))}
          </ul>
        )}
      </Row>
      {exposure.map((d) => (
        <Row key={d.dimension} k={DIMENSION_LABEL[d.dimension]} testid={`group-exposure-${d.dimension}`}>
          <span className="tabular">
            {d.moved.map((b, i) => (
              <React.Fragment key={b.id}>
                {i > 0 && "; "}
                <span className={cn(b.kind === "not_available" && "text-warning-700")}>{b.label}</span> {pctOr(b.beforePct)} → {pctOr(b.afterPct)}
              </React.Fragment>
            ))}
          </span>
          {d.coverage.after != null && d.coverage.after < 99.95 && (
            <span className="block text-2xs text-ink-500">
              {d.coverage.after < 0.05 ? "No source states this for these holdings yet: shown as not available, never as zero." : `Known for ${pct(d.coverage.after)} of the value it applies to; the rest is not available, never counted as zero.`}
            </span>
          )}
        </Row>
      ))}
      {(paper.largest.before || paper.largest.after) && (
        <Row k="Largest holding" testid="group-largest">
          <span className="tabular">
            {paper.largest.before?.name === paper.largest.after?.name ? (
              <>
                {paper.largest.after?.name} {pctOr(paper.largest.before?.pct ?? null)} → {pctOr(paper.largest.after?.pct ?? null)}
              </>
            ) : (
              <>
                {paper.largest.before ? `${paper.largest.before.name} ${pctOr(paper.largest.before.pct)}` : "none"} → {paper.largest.after ? `${paper.largest.after.name} ${pctOr(paper.largest.after.pct)}` : "none"}
              </>
            )}
          </span>
          <span className="block text-2xs text-ink-500">Held directly; holdings inside funds are shown on Portfolio › Exposure.</span>
        </Row>
      )}
      {(paper.cash.length > 0 || paper.problems.length > 0) && (
        <Row k="Cash" testid="group-cash" tone={paper.problems.length ? "bad" : undefined}>
          <ul className="tabular">
            {paper.cash.map((c) => (
              <li key={c.holdingId}>
                {c.name} ({c.accountName}) {money(c.before)} → {money(c.after)} ({c.change > 0 ? "+" : "\u2212"}
                {money(Math.abs(c.change))})
              </li>
            ))}
            {paper.problems.map((p) => (
              <li key={p} className="text-negative-600">
                {p}
              </li>
            ))}
          </ul>
        </Row>
      )}
      {sells && (
        <Row k="Tax" testid="group-tax" tone={tax.length ? "warn" : undefined}>
          {tax.length ? tax.join(" ") : "Tax treatment and cost basis are recorded."} No realised gain is estimated.
        </Row>
      )}
      {tradeOff && (
        <Row k="Trade-off" testid="group-trade-off">
          {tradeOff} <span className="text-2xs text-ink-500">({judgment})</span>
        </Row>
      )}
      {open && (
        <Row k="Still open" testid="group-open" tone="warn">
          {open}
        </Row>
      )}
    </dl>
  );
}

