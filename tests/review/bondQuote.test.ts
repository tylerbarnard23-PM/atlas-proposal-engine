import { describe, expect, it } from "vitest";
import { quantityPriceText } from "@/components/review/quantityPriceText";

// Final polish P3 (muni investigation): the NY GO 3.5% 2032 line in the fictional Okafor statement is 200,000 face at
// 98.85 per 100 = 197,700, and the import values it correctly. Only the review table's "200,000 × $98.85" read as if
// quantity × price should equal the value. Display only: the valuation and its checks are unchanged.

const money = (n: number) => `$${n.toLocaleString("en-US", { minimumFractionDigits: 2 })}`;
const bond = { quantity: 200_000, price: 98.85, nativeMarketValue: 197_700, assetClass: "fixed_income", identifier: { type: "cusip" } };

describe("quantity and price as quoted", () => {
  it("a bond priced per 100 of face value says so", () => {
    expect(quantityPriceText(bond, money)).toBe("200,000 face × $98.85 per 100");
  });

  it("a share priced per unit is unchanged", () => {
    expect(quantityPriceText({ quantity: 120, price: 410.5, nativeMarketValue: 49_260, assetClass: "equity", identifier: { type: "ticker" } }, money)).toBe("120 × $410.50");
  });

  it("a bond whose figures match neither convention isn't labelled per 100 (the existing flag reports it)", () => {
    expect(quantityPriceText({ ...bond, nativeMarketValue: 150_000 }, money)).toBe("200,000 × $98.85");
  });

  it("a fixed-income fund quoted per unit (by its ticker) is never labelled per 100", () => {
    expect(quantityPriceText({ quantity: 1_000, price: 98.85, nativeMarketValue: 988.5, assetClass: "fixed_income", identifier: { type: "ticker" } }, money)).toBe("1,000 × $98.85");
  });

  it("quantity alone, and nothing", () => {
    expect(quantityPriceText({ quantity: 50, nativeMarketValue: 100 }, money)).toBe("50 units");
    expect(quantityPriceText({ nativeMarketValue: 100 }, money)).toBeNull();
  });
});
