import { quantityPriceBasis, quotedPer100 } from "@/engines/quantityPrice";

// Final polish P3: how a holding's quantity and price read on the value review, by the one pricing convention every
// quantity × price check uses (#46). A bond quoted per 100 of face value says so ("200,000 face × $98.85 per 100"), so
// it doesn't read as quantity × price = value. Display only: the valuation and its flags are unchanged.

const TOLERANCE = 0.02; // the same 2% the review table's "Qty × price ≠ value" flag uses

export function quantityPriceText(
  h: { quantity?: number | null; price?: number | null; nativeMarketValue?: number | null; assetClass?: string; assetType?: string; identifier?: { type: string } },
  money: (n: number) => string,
): string | null {
  if (h.quantity == null) return null;
  if (h.price == null) return `${h.quantity.toLocaleString()} units`;
  const per100 = quotedPer100(h) && quantityPriceBasis(h.quantity, h.price, h.nativeMarketValue, TOLERANCE) === "per_100";
  return per100 ? `${h.quantity.toLocaleString()} face × ${money(h.price)} per 100` : `${h.quantity.toLocaleString()} × ${money(h.price)}`;
}
