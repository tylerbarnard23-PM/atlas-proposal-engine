import type { Holding } from "@/domain/types";

// Value review's Undo (the re-review of ae608a8): an action here changes a few fields of a holding, so its Undo puts
// back those fields only, as they were before the first action since the last Undo. Anything recorded since on another
// field (a cost basis answered on Stratovell AI, a tax fact, a note) is kept. Undo used to write the whole earlier
// record back, which overwrote a later cost-basis answer, or was refused by the cost-basis rule and then disappeared.

/** What a value correction changes. */
export const CORRECTION_FIELDS = ["nativeMarketValue", "proposalApprovedValue", "valuationSource", "quoteType", "priceFreshness", "advisorVerification"] as const;
/** What Confirm (one row or several) changes. */
export const CONFIRM_FIELDS = ["advisorVerification"] as const;
export type ReviewField = (typeof CORRECTION_FIELDS)[number];
/** The fields an Undo restores, as they were: a field that was absent is restored as absent. */
export type UndoRecord = Partial<Pick<Holding, ReviewField>>;

/** The earlier values of `fields`, added to what is already remembered (the earliest value of each field is kept). */
export function rememberBefore(prev: UndoRecord | undefined, h: Holding, fields: readonly ReviewField[]): UndoRecord {
  const out: UndoRecord = { ...prev };
  for (const f of fields) if (!Object.prototype.hasOwnProperty.call(out, f)) (out as Record<string, unknown>)[f] = h[f];
  return out;
}

/** The fields a value correction writes: the advisor's amount, dated today, and nothing else on the holding. */
export function valueCorrection(value: number, note: string, today: string): Pick<Holding, ReviewField> {
  return {
    nativeMarketValue: value,
    proposalApprovedValue: undefined,
    valuationSource: { kind: "advisor_override", asOf: today, confidence: "high", note },
    quoteType: "advisor_entered",
    priceFreshness: "manual",
    advisorVerification: "advisor_reviewed",
  };
}

/**
 * Undo for `ids`: each remembered record is written back with `restore` (the store's patchHolding). A record that
 * fails to restore stays remembered, so its Undo stays available; the others are done.
 */
export function undoReview(remembered: ReadonlyMap<string, UndoRecord>, ids: readonly string[], restore: (id: string, rec: UndoRecord) => boolean): { restored: string[]; remaining: Map<string, UndoRecord> } {
  const restored = ids.filter((id) => {
    const rec = remembered.get(id);
    return !!rec && restore(id, rec);
  });
  const remaining = new Map(remembered);
  restored.forEach((id) => remaining.delete(id));
  return { restored, remaining };
}
