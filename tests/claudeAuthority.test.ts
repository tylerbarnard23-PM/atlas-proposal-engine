import { describe, expect, it } from "vitest";
import { CONNECTOR_TOOLS } from "@/server/connector/session";

// Task 7: Claude can never approve recommendations, approve versions or issue documents for the advisor. No tool
// Claude can call through the connector approves, issues or presents anything; a returned draft that claims approval
// arrives unapproved (tests/agentAcceptance.test.ts, "a draft that claims the advisor's approval").

describe("Claude's authority", () => {
  it("no tool Claude can call approves, issues or presents", () => {
    const names = CONNECTOR_TOOLS.map((t) => t.name);
    expect(names.length).toBeGreaterThan(0);
    for (const n of names) expect(n).not.toMatch(/approve|issue|generate|present|deliver|snapshot|pdf|version/i);
  });
});
