import { describe, expect, it } from "vitest";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { CapacityFact } from "@/engines/capacityFacts";
import { CapacityFactsList, capacityValueText } from "@/components/profile/CapacityFacts";

// Spec 4.2 on the advisor's screen: the capacity facts sit beside the capacity assessment, each with its formula and
// inputs. A missing input reads "Can't calculate", never zero; no threshold, band or good/bad colour. Fictional figures.

const f = (id: CapacityFact["id"], unit: CapacityFact["unit"], value: number | null, reason: string | null = null): CapacityFact => ({
  id,
  label: id.replace(/_/g, " "),
  unit,
  value,
  reason,
  formula: `Formula for ${id}`,
  inputs: ["liquidity", "investable_assets"],
  rates: [],
});

describe("capacity facts beside the capacity assessment", () => {
  it("writes each value in its unit", () => {
    expect(capacityValueText(f("money_needed_3y", "pct", 15))).toBe("15.0%");
    expect(capacityValueText(f("secure_income_cover", "ratio", 1.6))).toBe("1.6×");
    expect(capacityValueText(f("reserve_months", "months", 6))).toBe("6.0 months");
    expect(capacityValueText(f("years_to_first_need", "years", 1))).toBe("1 year");
    expect(capacityValueText(f("years_to_first_need", "years", 8))).toBe("8 years");
    expect(capacityValueText(f("reserve_months", "months", null, "Can't calculate: Income and expenses not recorded."))).toBe("Can't calculate: Income and expenses not recorded.");
  });

  it("lists every fact with its formula and inputs, and a fact it can't calculate says why instead of a zero", () => {
    const html = renderToStaticMarkup(
      React.createElement(CapacityFactsList, {
        facts: [f("money_needed_3y", "pct", 15), f("reserve_months", "months", null, "Can't calculate: Income and expenses not recorded."), { ...f("reserve_months", "months", 5.5), id: "debt_service", rates: [{ pair: "EUR→USD", rate: 1.1, asOf: "2026-12-12" }] }],
      })
    );
    expect(html).toContain("15.0%");
    expect(html).toContain("Can&#x27;t calculate: Income and expenses not recorded.");
    expect(html).toContain("Formula for money_needed_3y");
    expect(html).toContain("Liquidity needs");
    expect(html).toContain("EUR→USD 1.1 (2026-12-12)");
    expect(html).not.toMatch(/0\.0 months/);
    // Neutral presentation: no colour that reads as good or bad, and no band.
    expect(html).not.toMatch(/(red|green|amber|emerald|rose)-\d00/);
    expect(html).not.toMatch(/\b(low|moderate|high) capacity\b/i);
    expect(html).toContain("calculated, not scored");
  });
});
