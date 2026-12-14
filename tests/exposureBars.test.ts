import { describe, expect, it } from "vitest";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { ExposureBucket } from "@/engines/exposureEngine";
import { BucketRows, basesIn } from "@/components/exposure/ExposureBars";

// PR 4: the exposure bars show one figure when the working draft changes nothing, current-to-proposed when it does,
// and keep buckets the dimension doesn't apply to apart from the sourced ones.

const bucket = (b: Partial<ExposureBucket> & Pick<ExposureBucket, "id" | "label" | "kind">): ExposureBucket => ({
  current: 0,
  proposed: 0,
  currentPct: null,
  proposedPct: null,
  deltaPts: null,
  parts: [],
  ...b,
});
const SIC = bucket({ id: "sic:D", label: "D: Manufacturing", kind: "known", current: 100, proposed: 50, currentPct: 20, proposedPct: 10, deltaPts: -10, parts: [{ basis: "verified", via: "direct", current: 100, proposed: 50 }] });
const FUNDS = bucket({ id: "funds", label: "Funds: industry not available", kind: "not_applicable", current: 200, proposed: 200, currentPct: 40, proposedPct: 40, deltaPts: 0, parts: [{ basis: "recorded", via: "fund_level", current: 200, proposed: 200 }] });
const NA = bucket({ id: "na", label: "Not available", kind: "not_available", current: 100, proposed: 100, currentPct: 20, proposedPct: 20, deltaPts: 0, parts: [{ basis: "not_available", via: "direct", current: 100, proposed: 100 }] });
const totals = { current: 500, proposed: 500 };
const render = (compare: boolean) => renderToStaticMarkup(React.createElement(BucketRows, { buckets: [SIC, FUNDS, NA], totals, compare }));

describe("exposure bars (PR 4)", () => {
  it("shows current to proposed with the change in points when the draft changes something", () => {
    const html = render(true);
    expect(html).toContain("20.0%");
    expect(html).toContain("10.0%");
    expect(html).toContain("−10.0 pts");
    expect(html).toContain("current, ");
  });

  it("shows one figure and no repeated no-change column when the draft changes nothing", () => {
    const html = render(false);
    expect(html).not.toContain("no change");
    expect(html).not.toContain(" proposed");
    expect(html).toContain("20.0%");
  });

  it("names each bucket's source for screen readers, and a fund bucket as not applying", () => {
    const html = render(false);
    expect(html).toContain("Source: Verified source.");
    expect(html).toContain("Source: doesn&#x27;t apply.");
    expect(html).toContain("Source: Not available.");
  });

  it("keeps not-applicable buckets out of the basis legend", () => {
    const { bases, notApplicable } = basesIn([SIC, FUNDS, NA]);
    expect([...bases].sort()).toEqual(["not_available", "verified"]);
    expect(notApplicable).toBe(true);
  });
});
