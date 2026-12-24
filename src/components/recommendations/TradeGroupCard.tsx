"use client";

import * as React from "react";
import { ChevronDown } from "lucide-react";
import type { GroupPaper } from "@/engines/groupPaper";
import type { TradeGroup } from "@/engines/recommendationGroups";
import { questionLabel } from "@/engines/clientDiscovery";
import { Card, CardBody } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { cn } from "@/utils/cn";
import { WorkingPaper } from "./WorkingPaper";

// Final polish P1 (docs/roadmap/FINAL_POLISH.md): one of Claude's implementation groups as one decision on
// Recommendations. It shows what the group does, Claude's explanation (labelled as Claude's), the client evidence the
// decision relied on, the group's own before and after, funding and tax (groupPaper, the shared engines), and one Approve
// and one "Show in client proposal" control that drive every trade together. Each trade's own record stays editable
// under "Edit trade details".

export function TradeGroupCard(props: {
  index: number;
  group: TradeGroup;
  paper: GroupPaper | null;
  money: (n: number | null) => string;
  /** Why the group can't be approved now (one trade's reason), or null. */
  blocked: string | null;
  onApprove: (approved: boolean) => void;
  onShow: (shown: boolean) => void;
  /** The per-trade cards, rendered only when the advisor opens the details. */
  trades: () => React.ReactNode;
  /** UI polish PR 4 (8g): a sentence of the group's reason held out of the client proposal, with its Edit action. */
  note?: React.ReactNode;
}) {
  const { group, paper, money, blocked } = props;
  const approved = group.legs.every((l) => l.approvedByAdvisor);
  const partly = !approved && group.legs.some((l) => l.approvedByAdvisor);
  const shown = group.legs.every((l) => l.includeInPdf);
  const rationale = group.legs.find((l) => l.rationale?.trim())?.rationale?.trim() ?? null;
  const strategy = group.strategy?.allocationStrategy;
  const cites = strategy?.citations?.groups.find((g) => g.groupId === group.groupId) ?? null;
  const basis = strategy?.clientBasis ?? [];
  const [open, setOpen] = React.useState(false);
  const label = `trade group ${props.index}`;
  return (
    <Card
      id={`group-${group.groupId}`}
      className={cn("border-l-4", approved ? "border-l-positive-500" : "border-l-gold-400")}
      data-testid="trade-group"
      data-approved={approved ? "true" : "false"}
    >
      <CardBody className="px-4 py-3 sm:px-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
          <label
            className={cn("flex min-h-11 shrink-0 items-center gap-2 text-[13px] font-medium sm:min-h-0 sm:pt-1", blocked ? "cursor-not-allowed text-ink-400" : "cursor-pointer text-ink-800")}
            title={blocked ?? undefined}
          >
            <input
              type="checkbox"
              className="h-5 w-5 accent-positive-600"
              checked={approved}
              disabled={!!blocked && !approved}
              aria-label={`Approve ${label}: ${group.title}`}
              onChange={(e) => props.onApprove(e.target.checked)}
              data-testid="trade-group-approve"
            />
            <span className="sm:sr-only">Approved</span>
          </label>
          <div className="min-w-0 flex-1">
            <p className="text-[12px] text-ink-600">
              Trade group {props.index}
              {group.accounts.length ? ` in ${group.accounts.join(" and ")}` : ""} · {group.legs.length} trade{group.legs.length === 1 ? "" : "s"}, applied together
            </p>
            <h4 className="mt-0.5 font-serif text-[17px] leading-snug text-ink-900" data-testid="trade-group-title">
              {group.title}
            </h4>
            <ul className="mt-1 text-[13px] text-ink-700 tabular" data-testid="trade-group-legs">
              {(paper?.legs ?? []).map((l) => (
                <li key={l.id}>
                  {l.change === "reduce" ? "Reduce" : "Buy more of"} {l.name} by {money(l.amount)} ({l.accountName})
                </li>
              ))}
            </ul>
            {partly && <Badge tone="warning">Partly approved: open the trade details</Badge>}
            {blocked && !approved && (
              <p className="mt-1 text-[13px] text-warning-700" data-testid="trade-group-blocked">
                {blocked}
              </p>
            )}
            {rationale && (
              <p className="mt-2 text-[13px] text-ink-800" data-testid="trade-group-why">
                <span className="font-medium">Claude&apos;s explanation:</span> {rationale}
              </p>
            )}
            {props.note}
            {cites?.judgement && (
              <p className="mt-1 text-[13px] text-ink-700">
                <span className="font-medium">Claude&apos;s judgment:</span> {cites.judgement}
              </p>
            )}
            {basis.length > 0 && (
              <div className="mt-2 text-[13px] text-ink-700" data-testid="trade-group-evidence">
                <span className="font-medium text-ink-800">Client evidence it relies on</span> (as recorded and reviewed in Stratovell)
                <ul className="mt-0.5 list-disc pl-5">
                  {basis.map((b) => (
                    <li key={b.question}>
                      {questionLabel(b.question)}: “{b.said}”
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {paper && <WorkingPaper paper={paper} money={money} tradeOff={cites?.tradeOffs ?? null} open={null} judgment="Claude's judgment" />}
            <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
              <label className="flex min-h-11 items-center gap-2 text-[13px] text-ink-800 sm:min-h-0">
                <input type="checkbox" className="h-4 w-4 accent-navy-700" checked={shown} onChange={(e) => props.onShow(e.target.checked)} data-testid="trade-group-show" aria-label={`Show ${label} in client proposal`} />
                Show in client proposal
              </label>
              <button
                type="button"
                className="inline-flex min-h-11 items-center gap-1 text-[13px] font-medium text-navy-700 hover:underline sm:min-h-0"
                aria-expanded={open}
                onClick={() => setOpen((o) => !o)}
                data-testid="trade-group-details"
              >
                <ChevronDown className={cn("h-4 w-4 transition-transform", open && "rotate-180")} aria-hidden />
                {open ? "Hide trade details" : "Edit trade details"}
              </button>
            </div>
            {open && <div className="mt-3 space-y-3 border-t border-ink-100 pt-3">{props.trades()}</div>}
          </div>
        </div>
      </CardBody>
    </Card>
  );
}
