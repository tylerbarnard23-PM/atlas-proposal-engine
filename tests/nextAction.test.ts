import { describe, expect, it } from "vitest";
import { nextAction } from "@/engines/nextAction";
import { readinessTasks } from "@/engines/readinessTasks";
import type { ComplianceCheck } from "@/domain/types";

// Task 3: one next action per screen, from the same readiness view every surface reads (Task 2) and the approved
// versions. Pure: it adds no rule.

const check = (code: string, passed: boolean): ComplianceCheck => ({ code, label: code, passed, detail: "" }) as ComplianceCheck;
const brief = { notDiscussed: 2, unreviewed: 3, conflicts: ["x"] };
// Checks in an order unlike the stages', so stage order is what the test sees.
const view = (failing: string[]) => readinessTasks(["recommendation_approved", "unverified_holdings", "advisor_profile", "client_profile", ...failing].filter((c, i, a) => a.indexOf(c) === i).map((c) => check(c, !failing.includes(c))), brief);

describe("nextAction", () => {
  it("starts statement-first when there are no holdings", () => {
    const a = nextAction({ holdings: 0, view: view(["holdings_present", "client_profile"]), latest: null });
    expect(a).toEqual({ label: "Upload the client's statements", href: "/onboarding", stage: "portfolio" });
  });

  it("then names the first required item in stage order, linking to its stage", () => {
    const a = nextAction({ holdings: 8, view: view(["recommendation_approved", "unverified_holdings", "client_profile"]), latest: null });
    expect(a.stage).toBe("client");
    expect(a.label).toBe("Complete the client profile");
    expect(a.href).toBe("/engagement/client/profile");
    const b = nextAction({ holdings: 8, view: view(["recommendation_approved", "unverified_holdings"]), latest: null });
    expect(b.stage).toBe("portfolio");
    expect(b.href.startsWith("/engagement/portfolio/accounts")).toBe(true);
  });

  it("ignores optional and informational items", () => {
    const a = nextAction({ holdings: 8, view: view([]), latest: null });
    expect(a).toEqual({ label: "Approve version 1", href: "/engagement/deliver/review#approve-version", stage: "deliver" });
  });

  it("asks for a new version when the latest no longer matches the workspace", () => {
    const a = nextAction({ holdings: 8, view: view([]), latest: { id: "s2", version: 2, current: false, finalIssued: true } });
    expect(a.label).toBe("Approve version 3");
  });

  it("then the final PDF for the current version, then presenting it", () => {
    expect(nextAction({ holdings: 8, view: view([]), latest: { id: "s1", version: 1, current: true, finalIssued: false } })).toEqual({
      label: "Issue the final PDF for version 1",
      href: "/engagement/deliver/review#approved-versions",
      stage: "deliver",
    });
    expect(nextAction({ holdings: 8, view: view([]), latest: { id: "s1", version: 1, current: true, finalIssued: true } })).toEqual({
      label: "Present version 1",
      href: "/meeting/s1",
      stage: "deliver",
    });
  });

  it("keeps every label short", () => {
    const cases = [
      nextAction({ holdings: 0, view: view([]), latest: null }),
      nextAction({ holdings: 8, view: view(["strategy_terms"]), latest: null }),
      nextAction({ holdings: 8, view: view(["some_future_code"]), latest: null }),
    ];
    for (const c of cases) expect(c.label.split(/\s+/).length).toBeLessThanOrEqual(12);
  });
});
