import type { Holding } from "@/domain/types";
import type { NormalizedHolding } from "./normalizationEngine";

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

// The value check's flags (Accounts & Assets' Confirm holding values), moved here unchanged so the import review's
// statement confirmation reads the same ones (final usability task 5).
/** A value-check flag: what the advisor checks against the source; a blocking one keeps the value out of bulk confirm. */
export type ValueFlag = { label: string; blocksBulk: boolean; title?: string };

// Flags are worked out from the holding's own numbers, not its stored
// data-quality list: that list goes stale after a correction, and one of its
// codes also just means "not reviewed yet", which every imported row is.
export function valueFlags(h: Holding & { valuation?: NormalizedHolding["valuation"] }): ValueFlag[] {
  const out: ValueFlag[] = [];
  // The native value can still be confirmed; it just can't be converted.
  if (h.valuation?.status === "unvalued")
    out.push({ label: "No FX rate", blocksBulk: false, title: `No ${h.valuation.currency}/${h.valuation.reportingCurrency} exchange rate: left out of totals until one is added in Exchange rates.` });
  if (h.priceFreshness === "stale") out.push({ label: "Price out of date", blocksBulk: true });
  if (h.valuationSource.kind === "mock") out.push({ label: "Placeholder price", blocksBulk: true });
  if (!h.nativeMarketValue) out.push({ label: "No value", blocksBulk: true, title: "The source gave no value for this holding." });
  if (h.quantity != null && h.price != null && h.nativeMarketValue && h.valuationSource.kind !== "advisor_override") {
    // Bonds are priced per 100 of face value: 250,000 × 100.42 = $251,050.
    const off = (gross: number) => Math.abs(gross - h.nativeMarketValue) / Math.abs(h.nativeMarketValue);
    const gross = h.quantity * h.price;
    if (off(gross) > 0.02 && off(gross / 100) > 0.02) out.push({ label: "Qty × price ≠ value", blocksBulk: true, title: "Quantity × price differs from the value by more than 2%." });
  }
  const mismatch = h.dataQuality.find((d) => d.code === "DOCUMENT_TOTAL_MISMATCH");
  if (mismatch) out.push({ label: "Statement total mismatch", blocksBulk: true, title: mismatch.message });
  const balanceOnly = h.dataQuality.find((d) => /only this account's balance/.test(d.message));
  if (balanceOnly) out.push({ label: "Balance only", blocksBulk: false, title: balanceOnly.message });
  // #104: an undated value is checked one by one; confirming it doesn't date it.
  if (!h.valuationDate)
    out.push({ label: "No date", blocksBulk: true, title: "No valuation date is recorded for this value. Check its date against the source; confirming the value doesn't add one." });
  // #105: a position whose class the source didn't state is left unclassified, not guessed.
  if (h.assetClass === "custom" && !balanceOnly && (h.identifier || h.quantity != null))
    out.push({ label: "Class not stated", blocksBulk: false, title: "The source doesn't say what kind of investment this is, so it's counted as Other / unclassified." });
  return out;
}
