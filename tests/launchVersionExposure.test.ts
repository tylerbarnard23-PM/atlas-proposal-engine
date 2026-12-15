import { describe, expect, it } from "vitest";
import type { ExposureBucket, ExposureDimension, ExposureResult } from "@/engines/exposureEngine";
import { exposureDimensionNote, exposureDimensionTitle, exposureDimensionsShown, exposureOmittedText } from "@/engines/versionExposure";

// Launch (docs/roadmap/LAUNCH_CONFIGURATION.md): a version's exposure, on Deliver and in the advisor record, names SEC
// EDGAR, SEC SIC or N-PORT only when the version actually used them (historical provenance keeps its words), and a
// dimension nothing in the version records is named in one sentence instead of an empty table.

const bucket = (id: string, label: string, kind: ExposureBucket["kind"], current: number): ExposureBucket => ({
  id,
  label,
  kind,
  current,
  proposed: current,
  currentPct: current,
  proposedPct: current,
  deltaPts: 0,
  parts: [],
});
const dim = (d: ExposureDimension, buckets: ExposureBucket[], coverage: number | null) => ({
  dimension: d,
  buckets,
  coverage: { of: d === "industry" ? ("single_company" as const) : ("portfolio" as const), current: coverage, proposed: coverage },
  gaps: [],
  suggestions: [],
});
const exposure = (sources: ExposureResult["sources"], known: Partial<Record<ExposureDimension, boolean>>): ExposureResult => ({
  reportingCurrency: "USD",
  totals: { current: 100, proposed: 100 },
  dimensions: {
    asset_class: dim("asset_class", [bucket("equity", "Equity", "known", 100)], 1),
    industry: dim("industry", known.industry ? [bucket("sic:3571", "Manufacturing", "known", 10), bucket("na", "Not available", "not_available", 90)] : [bucket("na", "Not available", "not_available", 100)], known.industry ? 0.1 : 0),
    geography: dim("geography", known.geography ? [bucket("US", "United States", "known", 40)] : [bucket("na", "Not available", "not_available", 100)], known.geography ? 0.4 : 0),
    currency: dim("currency", [bucket("USD", "USD", "known", 100)], 1),
  },
  concentration: [],
  lookThrough: [],
  unvalued: [],
  sources,
});
const SEC = [{ label: "SEC EDGAR (synthetic recorded response)", asOf: "2026-12-14" }];
const NPORT = [{ label: "SEC N-PORT filing", asOf: "2026-09-30" }];
const ADVISOR = [{ label: "Advisor-entered", asOf: "2026-12-15" }];
const ALL: ExposureDimension[] = ["asset_class", "industry", "geography", "currency"];
const JARGON = /\bSEC\b|EDGAR|GICS|N-PORT|OpenFIGI/;

describe("a version's exposure wording follows what the version used", () => {
  it("names no data provider when no SEC or N-PORT source was used", () => {
    const x = exposure(ADVISOR, { industry: true, geography: true });
    expect(exposureDimensionTitle(x, "industry")).toBe("Industry");
    for (const d of ALL) {
      expect(exposureDimensionTitle(x, d)).not.toMatch(JARGON);
      expect(exposureDimensionNote(x, d)).not.toMatch(JARGON);
    }
  });

  it("keeps the SEC SIC title and note for a version that used SEC EDGAR, and the N-PORT notes where N-PORT was used", () => {
    const sec = exposure(SEC, { industry: true });
    expect(exposureDimensionTitle(sec, "industry")).toBe("Industry (SEC SIC)");
    expect(exposureDimensionNote(sec, "industry")).toMatch(/Standard Industrial Classification/);
    const nport = exposure(NPORT, { geography: true });
    expect(exposureDimensionNote(nport, "geography")).toMatch(/N-PORT/);
    expect(exposureDimensionNote(nport, "currency")).toMatch(/N-PORT/);
  });

  it("shows asset class always, and another dimension only when the version records some of it", () => {
    expect(exposureDimensionsShown(exposure(ADVISOR, {}))).toEqual(["asset_class", "currency"]);
    expect(exposureDimensionsShown(exposure(ADVISOR, { industry: true }))).toEqual(["asset_class", "industry", "currency"]);
  });

  it("says in one sentence which dimensions aren't shown, and nothing when all are", () => {
    const text = exposureOmittedText(exposure(ADVISOR, {}));
    expect(text).toMatch(/industry/i);
    expect(text).toMatch(/issuer country/i);
    expect(text).toMatch(/not shown|aren.t shown/i);
    expect(text).not.toMatch(JARGON);
    expect(exposureOmittedText(exposure(ADVISOR, { industry: true, geography: true }))).toBe("");
  });
});
