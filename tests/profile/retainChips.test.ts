import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { load, store, textOf, type M } from "../support/allocationFixture";
import { OKAFOR_ACC, okafor } from "../support/okaforFixture";

// Final usability task 1 (docs/roadmap/FINAL_USABILITY.md): a concentration's "Keep" records the position's key (its
// ticker) on Securities to retain, so the retain chips on Claude's question card light for an entry naming the holding
// or its identifier, the rule the engines already use to match retained securities. Fictional data only.

vi.mock("zustand", async (orig) => ({ ...(await orig<typeof import("zustand")>()), create: (await import("../support/liveStore")).liveCreate }));

const T0 = new Date("2026-12-16T12:00:00Z");
let m: M;
beforeEach(async () => {
  vi.resetModules();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(T0);
  m = await load();
});
afterEach(() => vi.useRealTimers());

async function chips() {
  const { QuestionCard } = await import("@/components/engagement/QuestionCard");
  const html = renderToStaticMarkup(
    React.createElement(QuestionCard, { question: { text: "Should any holdings be kept whatever the mix?", decides: "What may be sold.", fields: ["securitiesToRetain"] } as never, scopeAccountIds: [OKAFOR_ACC], share: null })
  );
  const picker = html.slice(html.indexOf('data-testid="retain-picker"'));
  return [...picker.matchAll(/<button[^>]*aria-pressed="(true|false)"[^>]*>([\s\S]*?)<\/button>/g)].map(([, pressed, label]) => [textOf(label).trim(), pressed === "true"] as const);
}

describe("retain chips", () => {
  it("light for answers recorded as tickers (AAPL, NVDA, MSFT); VTI stays off", async () => {
    okafor(m, (s) => s.setDiscoveryAnswer("securitiesToRetain", { securities: ["AAPL", "nvda ", "MSFT"] }));
    const on = new Map(await chips());
    expect(on.get("Apple")).toBe(true);
    expect(on.get("NVIDIA")).toBe(true);
    expect(on.get("Microsoft")).toBe(true);
    expect(on.get("Vanguard Total Stock Market ETF")).toBe(false);
    expect(on.get("None: any position may be sold")).toBe(false);
  });

  it("still light for answers recorded by name", async () => {
    okafor(m, (s) => s.setDiscoveryAnswer("securitiesToRetain", { securities: ["Apple Inc."] }));
    const on = new Map(await chips());
    expect(on.get("Apple")).toBe(true);
    expect(on.get("NVIDIA")).toBe(false);
  });

  it("turning a chip off removes every entry naming it, by name or ticker; turning one on adds its name", async () => {
    okafor(m);
    const { retainChoices } = await import("@/components/engagement/questionCardState");
    const holdings = store(m).holdings;
    const choices = retainChoices(holdings, ["AAPL", "Apple Inc.", "MSFT", "Something held elsewhere"]);
    const apple = choices.find((c) => c.name === "Apple Inc.")!;
    expect(apple.on).toBe(true);
    expect(apple.toggled).toEqual(["MSFT", "Something held elsewhere"]);
    const nvidia = choices.find((c) => c.name === "NVIDIA Corporation")!;
    expect(nvidia.on).toBe(false);
    expect(nvidia.toggled).toEqual(["AAPL", "Apple Inc.", "MSFT", "Something held elsewhere", "NVIDIA Corporation"]);
  });
});
