"use client";

import * as React from "react";
import type { Recommendation } from "@/domain/types";
import { claudeWords, stillHeld, stillHeldFigures } from "@/engines/clientWording";
import { Button } from "@/components/ui/Button";
import { Drawer } from "@/components/ui/Drawer";

const list = (items: string[]) => (items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`);

/**
 * UI polish PR 4 (8g; docs/roadmap/UI_POLISH_PR4_DRAFT_CLAIMS.md), release candidate
 * (docs/roadmap/RELEASE_CANDIDATE_UI_POLISH.md, Phase 2 item 2): a record whose text still states a figure Stratovell
 * couldn't match. The client proposal leaves that sentence out until the advisor corrects the figure (Edit) or, having
 * checked it, confirms its source (Confirm source, a deliberate step of its own). The advisor record always keeps
 * Claude's sentence. Nothing here blocks approval.
 */
export function HeldNote({
  rec,
  onEdit,
  onConfirm,
}: {
  rec: Pick<Recommendation, "title" | "allocationLeg" | "rationale" | "clientBenefit" | "riskTradeoff" | "taxNote" | "heldSentences" | "heldFigures" | "confirmedFigures" | "allocationStrategy">;
  onEdit: () => void;
  onConfirm: () => void;
}) {
  const [confirming, setConfirming] = React.useState(false);
  const held = stillHeld(claudeWords(rec), rec);
  if (held.length === 0) return null;
  const figures = stillHeldFigures(claudeWords(rec), rec);
  return (
    <div role="note" className="mt-2 flex flex-wrap items-start gap-x-3 gap-y-1 rounded-md bg-warning-50 px-3 py-2 text-[13px] text-ink-800 ring-1 ring-inset ring-warning-500/40" data-testid="rec-held-sentences">
      <p className="min-w-0 flex-1">
        <span className="font-medium">Not in the client proposal until corrected or confirmed:</span> Stratovell can&apos;t match {list(figures)} in{" "}
        {held.map((h, i) => (
          <span key={i}>
            {i > 0 ? " and " : ""}&quot;{h}&quot;
          </span>
        ))}{" "}
        Correct the figure, or confirm its source if you have checked it. Claude&apos;s sentence stays in the advisor record.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="secondary" className="min-h-11 sm:min-h-0" onClick={onEdit}>
          Edit
        </Button>
        <Button size="sm" variant="ghost" className="min-h-11 sm:min-h-0" onClick={() => setConfirming(true)} data-testid="rec-held-confirm">Confirm source</Button>
      </div>
      <Drawer open={confirming} onClose={() => setConfirming(false)} title={`Confirm the source of ${list(figures)}`} width="max-w-md">
        <div className="space-y-3 text-[14px] text-ink-800" data-testid="rec-held-confirm-dialog">
          <p>
            Stratovell couldn&apos;t match {list(figures)} to any engine result or trade. Confirm only if you have checked {figures.length > 1 ? "these figures" : "this figure"} against
            a source you rely on.
          </p>
          <p>Once confirmed, the sentence prints in the client proposal as it reads now. The advisor record keeps Claude&apos;s original and notes that you confirmed its source.</p>
          <div className="flex flex-wrap justify-end gap-2 pt-1">
            <Button variant="secondary" onClick={() => setConfirming(false)}>
              Cancel
            </Button>
            <Button
              onClick={() => {
                setConfirming(false);
                onConfirm();
              }}
              data-testid="rec-held-confirm-yes"
            >
              Confirm source
            </Button>
          </div>
        </div>
      </Drawer>
    </div>
  );
}
