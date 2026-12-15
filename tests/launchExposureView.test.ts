import { describe, expect, it } from "vitest";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { ConcentrationRow, DimensionExposure, ExposureBucket, LookThrough } from "@/engines/exposureEngine";
import { DIMENSIONS, LEVELS, dimensionTabs, hasKnownData, industryLevelsApply } from "@/components/exposure/exposureView";
import { Concentration } from "@/components/exposure/Concentration";
import { holdingsLookupAvailability } from "@/components/exposure/enrichment";

// Launch configuration (docs/roadmap/LAUNCH_CONFIGURATION.md): Portfolio › Exposure shows no setup text, inactive
// control or empty chart. Missing data is still disclosed: a dimension with nothing known lists what to review.

const bucket = (b: Partial<ExposureBucket> & Pick<ExposureBucket, "id" | "label" | "kind">): ExposureBucket => ({ current: 0, proposed: 0, currentPct: null, proposedPct: null, deltaPts: null, parts: [], ...b });
const dim = (dimension: DimensionExposure["dimension"], coverage: [number | null, number | null], buckets: ExposureBucket[] = []): DimensionExposure => ({
  dimension,
  buckets,
  coverage: { of: dimension === "industry" ? "single_company" : "portfolio", current: coverage[0], proposed: coverage[1] },
  gaps: [],
  suggestions: [],
});

describe("Exposure dimensions", () => {
  it("say nothing of SEC, EDGAR, N-PORT, OpenFIGI or GICS", () => {
    const text = JSON.stringify([DIMENSIONS, LEVELS]);
    expect(text).not.toMatch(/SEC|EDGAR|N-PORT|OpenFIGI|GICS/);
    expect(DIMENSIONS.find((d) => d.id === "industry")!.label).toBe("Industry");
  });

  it("offer a tab only where the dimension applies; asset class always", () => {
    const tabs = dimensionTabs({ asset_class: dim("asset_class", [100, 100]), industry: dim("industry", [null, null]), geography: dim("geography", [0, 0]), currency: dim("currency", [100, 100]) });
    expect(tabs.map((t) => t.id)).toEqual(["asset_class", "geography", "currency"]);
  });

  it("show bars only when something is known; with nothing known the screen lists what to review instead", () => {
    expect(hasKnownData(dim("geography", [0, 0]))).toBe(false);
    expect(hasKnownData(dim("geography", [0, 12]))).toBe(true);
    expect(hasKnownData(dim("asset_class", [0, 0]))).toBe(true);
  });

  it("offer SIC grouping only when a SIC-coded industry is recorded", () => {
    expect(industryLevelsApply([bucket({ id: "category:Utilities", label: "Utilities (advisor category)", kind: "known" }), bucket({ id: "na", label: "Not available", kind: "not_available" })])).toBe(false);
    expect(industryLevelsApply([bucket({ id: "sic-division:D", label: "D: Manufacturing", kind: "known" })])).toBe(true);
  });
});

describe("Largest positions", () => {
  const row = (over: Partial<ConcentrationRow["throughFunds"]> = {}): ConcentrationRow => ({
    key: "ticker:AAPL",
    name: "Apple Inc.",
    direct: { current: 100, proposed: 100, currentPct: 10, proposedPct: 10 },
    throughFunds: { current: 0, proposed: 0, currentPct: 0, proposedPct: 0, via: [], unreported: { current: ["VTI"], proposed: ["VTI"] }, ...over },
  });
  const render = (rows: ConcentrationRow[], lookThrough: LookThrough[]) => renderToStaticMarkup(React.createElement(Concentration, { rows, lookThrough, compare: false }));

  it("leave out the through-funds column when no held fund has recorded holdings, and still say what isn't known", () => {
    const html = render([row()], [{ fund: "VTI", holdings: "not_available" }]);
    expect(html).not.toContain("Through funds");
    expect(html).not.toContain("Not reported");
    expect(html).toContain("No holdings are recorded for VTI");
  });

  it("keep it when a fund's holdings are recorded, with their date and no source jargon", () => {
    const html = render([row({ current: 40, proposed: 40, currentPct: 4, proposedPct: 4, via: [{ fund: "VTI", asOf: "2026-09-30", pct: 4 }], unreported: { current: [], proposed: [] } })], [{ fund: "VTI", holdings: "largest_only" }]);
    expect(html).toContain("Through funds");
    expect(html).toContain("VTI, holdings as of");
    expect(html).not.toContain("N-PORT");
  });
});

describe("holdings lookup availability", () => {
  const reply = (status: number, body: unknown) => async () => ({ ok: status === 200, status, json: async () => body });
  it("is available only when the server says so; any failure means not offered", async () => {
    expect(await holdingsLookupAvailability(reply(200, { holdingsLookup: true }))()).toBe(true);
    expect(await holdingsLookupAvailability(reply(200, { holdingsLookup: false }))()).toBe(false);
    expect(await holdingsLookupAvailability(reply(404, {}))()).toBe(false);
    expect(
      await holdingsLookupAvailability(async () => {
        throw new Error("offline");
      })()
    ).toBe(false);
  });
  it("asks the server once per tab", async () => {
    let calls = 0;
    const available = holdingsLookupAvailability(async () => (calls++, { ok: true, status: 200, json: async () => ({ holdingsLookup: true }) }));
    await Promise.all([available(), available(), available()]);
    expect(calls).toBe(1);
  });
});

describe("the classification review drawer", () => {
  const holding = { id: "h1", assetName: "Fictional Quartzline", identifier: { type: "ticker", value: "ZZQT" }, assetClass: "equity", currency: "USD" } as never;
  const render = async (lookupAvailable: boolean) => {
    const { ClassificationReview } = await import("@/components/exposure/ClassificationReview");
    return renderToStaticMarkup(React.createElement(ClassificationReview, { keyName: "ticker:ZZQT", holding, name: "Fictional Quartzline", lookupAvailable }));
  };
  it("offers no lookup where the server has none, and still lets the advisor enter the type and classification", async () => {
    const html = await render(false);
    expect(html).not.toMatch(/Look up|Public data|SEC|EDGAR|N-PORT|OpenFIGI/);
    expect(html).toContain("Security type");
    expect(html).toContain("Enter it yourself");
  });
  it("names no source agency where the lookup is offered", async () => {
    const html = await render(true);
    expect(html).toContain("Look up public data");
    expect(html).not.toMatch(/SEC|EDGAR|N-PORT|OpenFIGI/);
  });
});
