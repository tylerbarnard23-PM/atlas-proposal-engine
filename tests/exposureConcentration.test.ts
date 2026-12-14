import { describe, expect, it } from "vitest";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { ConcentrationRow } from "@/engines/exposureEngine";
import { Concentration, lookThroughNote, throughFundText } from "@/components/exposure/Concentration";

// #161: through-fund exposure that a fund doesn't report is never shown as none, and the draft's through-fund figure
// shows beside today's. Fictional securities only.

const side = (current: number, proposed: number, total = 1000) => ({ current, proposed, currentPct: (current / total) * 100, proposedPct: (proposed / total) * 100 });
const row = (key: string, name: string, direct: [number, number], through: [number, number], unreported: { current: string[]; proposed: string[] } = { current: [], proposed: [] }): ConcentrationRow => ({
  key,
  name,
  direct: side(...direct),
  throughFunds: { ...side(...through), via: through[0] || through[1] ? [{ fund: "Brightmere Total Market ETF", asOf: "2026-09-30", pct: 5 }] : [], unreported },
});

const BOTH = ["Brightmere Total Market ETF"];
const LISTED = row("cusip:999000101", "Zyloquant Computing Corp", [200, 200], [20, 0]);
const FLOOR = row("cusip:999000303", "Fictional Utility Co", [0, 0], [10, 10], { current: ["Harbourline Income Fund"], proposed: ["Harbourline Income Fund"] });
const UNKNOWN = row("ticker:ZZUN", "Unclassified Holdings Co", [100, 100], [0, 0], { current: BOTH, proposed: [] });
const html = (compare: boolean) => renderToStaticMarkup(React.createElement(Concentration, { rows: [LISTED, FLOOR, UNKNOWN], lookThrough: [{ fund: "Brightmere Total Market ETF", holdings: "largest_only" }], compare }));

describe("largest positions (#161)", () => {
  it("a security a held fund doesn't report reads Not reported, never none or a dash", () => {
    expect(throughFundText(UNKNOWN, "current", "none")).toBe("Not reported");
    expect(throughFundText(UNKNOWN, "proposed", "none")).toBe("none");
    expect(throughFundText(FLOOR, "current", "—")).toBe("at least 1.0%");
    expect(throughFundText(LISTED, "current", "—")).toBe("2.0%");
  });

  it("shows the draft's through-fund figure beside today's, on desktop and phone", () => {
    const h = html(true);
    expect(h).toContain("Through funds today");
    expect(h).toContain("Through funds, draft");
    // Desktop: the sold fund's look-through goes to zero in the draft.
    expect(h).toMatch(/2\.0%<\/td><td[^>]*>—<\/td>/);
    // Phone: today, then the draft.
    expect(h).toContain("2.0%, draft —".replace("—", "none"));
    expect(h).toContain("Not reported, draft none");
  });

  it("shows one through-fund column when the draft changes nothing", () => {
    const h = html(false);
    expect(h).not.toContain("Through funds, draft");
    expect(h).not.toContain(", draft");
  });

  it("explains how far the figures see into each fund", () => {
    expect(lookThroughNote([])).toBeNull();
    expect(lookThroughNote([{ fund: "Brightmere Total Market ETF", holdings: "largest_only" }])).toMatch(/largest holdings each fund reports, so they are a floor/);
    expect(lookThroughNote([{ fund: "Harbourline Income Fund", holdings: "not_available" }])).toBe("No holdings are recorded for Harbourline Income Fund, so what it holds is not reported.");
  });
});
