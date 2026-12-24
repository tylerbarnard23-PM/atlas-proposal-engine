"use client";

import type { Recommendation } from "@/domain/types";
import { stillHeld } from "@/engines/clientWording";
import { Button } from "@/components/ui/Button";

/**
 * UI polish PR 4 (8g; docs/roadmap/UI_POLISH_PR4_DRAFT_CLAIMS.md): a record whose own text still holds a sentence with a
 * figure Stratovell couldn't match. The client proposal leaves that sentence out until the advisor edits it; the advisor
 * record prints it. Nothing here blocks approval.
 */
export function HeldNote({ rec, onEdit }: { rec: Pick<Recommendation, "title" | "rationale" | "heldSentences" | "allocationStrategy">; onEdit: () => void }) {
  const held = stillHeld([rec.title, rec.rationale, ...(rec.allocationStrategy?.clientBasis ?? []).map((b) => b.supports)], rec.heldSentences);
  if (held.length === 0) return null;
  return (
    <div role="note" className="mt-2 flex flex-wrap items-start gap-x-3 gap-y-1 rounded-md bg-warning-50 px-3 py-2 text-[13px] text-ink-800 ring-1 ring-inset ring-warning-500/40" data-testid="rec-held-sentences">
      <p className="min-w-0 flex-1">
        <span className="font-medium">Not in the client proposal until edited:</span> Stratovell can&apos;t match a figure in{" "}
        {held.map((h, i) => (
          <span key={i}>
            {i > 0 ? " and " : ""}&quot;{h}&quot;
          </span>
        ))}{" "}
        It prints in the advisor record.
      </p>
      <Button size="sm" variant="secondary" className="min-h-11 sm:min-h-0" onClick={onEdit}>
        Edit
      </Button>
    </div>
  );
}
