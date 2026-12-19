import { describe, expect, it } from "vitest";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { bindingToken, returnHere, RETURN_VIEW_KEYS, returnTarget, safeReturnPath, withReturn } from "@/lib/returnLink";
import { READINESS_TABLE } from "@/engines/readinessTasks";
import { FirmReturnBar } from "@/components/firm/FirmSettings";

// Final usability task 6: the Firm page's "Back to" bar. The return target is a same-origin path, bound to the
// engagement the link was made in; switching client never returns into a different one.

const ENG = "eng_aaaaaaaaaaaaaaa1";
const OTHER = "eng_bbbbbbbbbbbbbbb2";

describe("safeReturnPath", () => {
  it("accepts a same-origin path made in this engagement", () => {
    expect(safeReturnPath("/engagement/deliver/review", ENG, ENG)).toBe("/engagement/deliver/review");
    expect(safeReturnPath("/engagement/proposal?step=review", ENG, ENG)).toBe("/engagement/proposal?step=review");
    expect(safeReturnPath("/dashboard", "sample", "sample")).toBe("/dashboard");
  });

  it("rejects anything that isn't a same-origin relative path", () => {
    for (const bad of [
      "https://evil.example/x",
      "http://evil.example",
      "//evil.example/x",
      "/\\evil.example",
      "\\\\evil.example",
      "/engagement\\..\\x",
      "javascript:alert(1)",
      "JaVaScRiPt:alert(1)",
      "data:text/html,x",
      "engagement/deliver",
      "",
      " /engagement/deliver",
      "/\t/evil.example",
      "/\n/evil.example",
      "/engagement/deliver review",
      "/firm-branding",
      "/firm-branding?return=/x",
    ])
      expect(safeReturnPath(bad, ENG, ENG), JSON.stringify(bad)).toBeNull();
    expect(safeReturnPath(null, ENG, ENG)).toBeNull();
  });

  it("returns null when the link was made in a different engagement, or names none", () => {
    expect(safeReturnPath("/engagement/deliver/review", OTHER, ENG)).toBeNull();
    expect(safeReturnPath("/engagement/deliver/review", null, ENG)).toBeNull();
    expect(safeReturnPath("/engagement/deliver/review", ENG, "sample")).toBeNull();
    expect(safeReturnPath("/engagement/deliver/review", "sample", "legacy")).toBeNull();
  });

  it("allows the clients home from anywhere (it belongs to no engagement)", () => {
    expect(safeReturnPath("/clients", null, ENG)).toBe("/clients");
    expect(safeReturnPath("/clients", OTHER, "sample")).toBe("/clients");
  });
});

describe("links into the Firm page", () => {
  it("the readiness link for firm details is the Firm page", () => {
    expect(READINESS_TABLE.advisor_profile.href.split("?")[0]).toBe("/firm-branding");
  });

  it("carry the screen and the engagement they were made in; other links are unchanged", () => {
    const href = withReturn("/firm-branding", "/engagement/deliver/review", ENG);
    const u = new URL(href, "http://x.localhost");
    expect(u.pathname).toBe("/firm-branding");
    expect(u.searchParams.get("return")).toBe("/engagement/deliver/review");
    expect(u.searchParams.get("for")).toBe(ENG);
    expect(safeReturnPath(u.searchParams.get("return"), u.searchParams.get("for"), ENG)).toBe("/engagement/deliver/review");
    expect(withReturn("/engagement/portfolio/accounts?review=1#x", "/engagement/deliver/review", ENG)).toBe("/engagement/portfolio/accounts?review=1#x");
    // Made on the Firm page itself: no return to the Firm page.
    expect(withReturn("/firm-branding", "/firm-branding", ENG)).toBe("/firm-branding");
  });

  it("name the tab's binding: the engagement, the sample or a browser with no engagements", () => {
    expect(bindingToken({ kind: "engagement", engagementId: ENG, key: "k", status: "live" })).toBe(ENG);
    expect(bindingToken({ kind: "sample", key: "k" })).toBe("sample");
    expect(bindingToken({ kind: "legacy", key: "k" })).toBe("legacy");
  });
});

describe("the Back to bar", () => {
  it("names the step it returns to", () => {
    expect(returnTarget("/engagement/deliver/review")).toEqual({ href: "/engagement/deliver/review", label: "Back to Approve & present" });
    expect(returnTarget("/engagement/proposal?step=review")).toEqual({ href: "/engagement/proposal?step=review", label: "Back to Proposal" });
    expect(returnTarget("/clients").label).toBe("Back to clients");
    expect(returnTarget("/onboarding").label).toBe("Continue to Statements");
    expect(returnTarget("/dashboard").label).toBe("Back to the engagement overview");
  });

  it("renders the bar for the engagement, or Back to clients when the engagement changed", () => {
    const ok = renderToStaticMarkup(React.createElement(FirmReturnBar, { returnParam: "/engagement/deliver/review", forParam: ENG, active: ENG }));
    expect(ok).toContain('href="/engagement/deliver/review"');
    expect(ok).toContain("Back to Approve &amp; present");
    const moved = renderToStaticMarkup(React.createElement(FirmReturnBar, { returnParam: "/engagement/deliver/review", forParam: OTHER, active: ENG }));
    expect(moved).not.toContain("/engagement/deliver/review");
    expect(moved).toContain('href="/clients"');
    expect(moved).toContain("Back to clients");
    const hostile = renderToStaticMarkup(React.createElement(FirmReturnBar, { returnParam: "//evil.example", forParam: ENG, active: ENG }));
    expect(hostile).not.toContain("evil");
    expect(hostile).toContain('href="/clients"');
    expect(renderToStaticMarkup(React.createElement(FirmReturnBar, { returnParam: null, forParam: null, active: ENG }))).toBe("");
  });
});

describe("fix round 1: the return keeps the step", () => {
  it("carries the view keys the app defines, and only those", () => {
    expect([...RETURN_VIEW_KEYS].sort()).toEqual(["discovery", "review", "share", "step", "view"]);
    expect(returnHere("/engagement/proposal", "?step=review")).toBe("/engagement/proposal?step=review");
    expect(returnHere("/engagement/proposal", "?e=eng_bbbbbbbbbbbbbbb2&q=hello&step=review&return=%2Fx&for=y&update=1")).toBe("/engagement/proposal?step=review");
    expect(returnHere("/engagement/client/goals", "?discovery=guided&q=risk")).toBe("/engagement/client/goals?discovery=guided");
    expect(returnHere("/dashboard", "")).toBe("/dashboard");
  });

  it("a return made on /engagement/proposal?step=review comes back to that exact path and query", () => {
    const href = withReturn("/firm-branding", returnHere("/engagement/proposal", "?step=review"), ENG);
    const u = new URL(href, "http://x.localhost");
    expect(u.searchParams.get("return")).toBe("/engagement/proposal?step=review");
    const back = safeReturnPath(u.searchParams.get("return"), u.searchParams.get("for"), ENG);
    expect(back).toBe("/engagement/proposal?step=review");
    expect(returnTarget(back!).href).toBe("/engagement/proposal?step=review");
  });

  it("never carries e= or any key outside the view keys, even when the return value names them", () => {
    expect(safeReturnPath("/engagement/proposal?step=review&e=eng_bbbbbbbbbbbbbbb2", ENG, ENG)).toBe("/engagement/proposal?step=review");
    expect(safeReturnPath("/engagement/proposal?q=hello&update=1", ENG, ENG)).toBe("/engagement/proposal");
    expect(safeReturnPath("/clients?e=eng_bbbbbbbbbbbbbbb2", null, ENG)).toBe("/clients");
  });
});

describe("fix round 1: encoded forms stay in this app", () => {
  const ORIGIN = "http://x.localhost";
  for (const raw of ["/%2F%2Fevil", "/%2f%2fevil.example/x", "/%5Cevil", "/%5C%5Cevil.example", "/clients/%2e%2e/engagement/x", "/engagement/%2e%2e/%2e%2e/x"]) {
    it(`${raw}: a same-origin path when bound, /clients when unbound`, () => {
      const bound = safeReturnPath(raw, ENG, ENG);
      expect(bound).not.toBeNull();
      expect(bound!.startsWith("/") && !bound!.startsWith("//")).toBe(true);
      expect(new URL(bound!, ORIGIN).origin).toBe(ORIGIN);
      expect(safeReturnPath(raw, null, ENG)).toBeNull();
      const bar = renderToStaticMarkup(React.createElement(FirmReturnBar, { returnParam: raw, forParam: null, active: ENG }));
      expect(bar).toContain('href="/clients"');
      expect(bar).not.toContain("evil");
    });
  }

  it("an encoded path that resolves to the Firm page itself is refused", () => {
    expect(safeReturnPath("/engagement/%2e%2e/firm-branding", ENG, ENG)).toBeNull();
  });
});
