import { describe, expect, it } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { stepTarget } from "@/lib/nextStepTarget";
import { READINESS_TABLE } from "@/engines/readinessTasks";
import { stageHref } from "@/lib/legacyRoutes";

// Task 7, review of #148: when the next item is on this page but needs another query or anchor (Accounts and
// ?review=1), the button must update the address so the page opens the item, then focus the control that resolves it,
// not the page heading.

const here = (pathname: string, search = "") => ({ pathname, search });

describe("stepTarget", () => {
  it("Accounts with ?review=1, from Accounts without it: update the address in place, then focus the review control", () => {
    const href = stageHref(READINESS_TABLE.unverified_holdings.href);
    expect(href).toBe("/engagement/portfolio/accounts?review=1#holdings-review");
    expect(stepTarget(here("/engagement/portfolio/accounts"), href)).toEqual({ mode: "update", href, anchor: "holdings-review", button: "Show me" });
  });

  it("the same address already open: focus the anchor's control without navigating", () => {
    expect(stepTarget(here("/engagement/portfolio/accounts", "?review=1"), "/engagement/portfolio/accounts?review=1#holdings-review")).toEqual({
      mode: "focus",
      href: "/engagement/portfolio/accounts?review=1#holdings-review",
      anchor: "holdings-review",
      button: "Show me",
    });
  });

  it("extra query on this page doesn't count as different; a different value does", () => {
    expect(stepTarget(here("/engagement/proposal", "?share=g1&step=review"), "/engagement/proposal?step=review").mode).toBe("focus");
    expect(stepTarget(here("/engagement/proposal", "?step=approve"), "/engagement/proposal?step=review").mode).toBe("update");
  });

  it("no anchor and nothing to change: focus the heading", () => {
    expect(stepTarget(here("/engagement/client/profile"), "/engagement/client/profile")).toEqual({ mode: "focus", href: "/engagement/client/profile", anchor: null, button: "Show me" });
  });

  it("another page: open it, naming where", () => {
    expect(stepTarget(here("/engagement/client/goals"), "/engagement/portfolio/accounts?review=1#holdings-review")).toEqual({
      mode: "open",
      href: "/engagement/portfolio/accounts?review=1#holdings-review",
      anchor: "holdings-review",
      button: "Open Accounts",
    });
    expect(stepTarget(here("/dashboard"), "/engagement/proposal#question-answers").button).toBe("Open Proposal");
    expect(stepTarget(here("/dashboard"), "/onboarding").button).toBe("Open Statements");
  });

  it("Task 7b run: a strategy re-review opens the Review step at the re-review note, not the step heading", () => {
    const href = stageHref(READINESS_TABLE.allocation_current.href);
    expect(href).toBe("/engagement/proposal?step=review#strategy-rereview");
    expect(stepTarget(here("/engagement/deliver"), href)).toMatchObject({ mode: "open", anchor: "strategy-rereview", button: "Open Proposal" });
  });

  it("the review queue marks its resolving control, so focus lands on it", async () => {
    const { ValueReviewTable } = await import("@/components/review/ValueReviewTable");
    const { STORY_ACCOUNTS, STORY_HOLDINGS } = await import("@/data/allocationStory");
    const { normalizeHoldings } = await import("@/engines/normalizationEngine");
    const holdings = normalizeHoldings(STORY_HOLDINGS.map((h) => ({ ...h, advisorVerification: "unverified" as const })), [], "USD");
    const html = renderToStaticMarkup(React.createElement(ValueReviewTable, { holdings, accounts: STORY_ACCOUNTS, reportingCurrency: "USD", onDetails: () => {}, highlight: true }));
    expect(html).toMatch(/data-resolve/);
  });
});
