import { describe, expect, it, vi } from "vitest";
import * as React from "react";
import { ACC, account, holding, textOf } from "./support/allocationFixture";

vi.mock("zustand", async (orig) => ({ ...(await orig<typeof import("zustand")>()), create: (await import("./support/liveStore")).liveCreate }));

// Task 9 screen review: the top bar counted "1 accounts" for a one-account client. Fictional data only.
describe("Task 9 screen review: top bar counts", () => {
  it("says 1 account and 1 holding in the singular, and 2 holdings in the plural", async () => {
    const { renderToStaticMarkup } = await import("react-dom/server");
    const { useAtlasStore } = await import("@/store/useStore");
    const { Topbar } = await import("@/components/layout/Topbar");
    // The counts describe the saved workspace, so they show once it has loaded (the launch review).
    useAtlasStore.setState({ hasHydrated: true, accounts: [account(ACC, "Joint brokerage")], holdings: [holding("h1", "Equity fund", "equity", 1000)] } as never);
    const one = textOf(renderToStaticMarkup(React.createElement(Topbar)));
    expect(one).toContain("1 account ");
    expect(one).toContain("1 holding ");
    expect(one).not.toMatch(/\b1 accounts\b|\b1 holdings\b/);
    useAtlasStore.setState({ holdings: [holding("h1", "Equity fund", "equity", 1000), holding("h2", "Cash", "cash", 10)] } as never);
    expect(textOf(renderToStaticMarkup(React.createElement(Topbar)))).toContain("2 holdings");
  });
});
