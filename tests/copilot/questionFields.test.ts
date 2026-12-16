import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { load, store, textOf, type M } from "../support/allocationFixture";
import { AAPL, OKAFOR_ACC, okafor } from "../support/okaforFixture";

// Final usability task 1 (docs/roadmap/FINAL_USABILITY.md): every field Claude may name in its question opens a working
// editor on the question card, and "Concentrated positions" is one of them. Fictional data only.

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

/** As in the run: the statement recorded no security type (cash aside). */
const untyped = () => m.useAtlasStore.setState({ holdings: store(m).holdings.map((h) => (h.assetClass === "cash" ? h : { ...h, assetType: undefined })) as never });

async function card(question: Record<string, unknown>) {
  const { QuestionCard } = await import("@/components/engagement/QuestionCard");
  return renderToStaticMarkup(React.createElement(QuestionCard, { question: { decides: "Which positions to reduce.", ...question } as never, scopeAccountIds: [OKAFOR_ACC], share: null }));
}

/** The markup of one field's block on the card. */
const block = (html: string, field: string) => {
  const start = html.indexOf(`data-field="${field}"`);
  if (start < 0) return null;
  const next = html.indexOf("data-field=", start + 1);
  return html.slice(start, next < 0 ? undefined : next);
};

describe("the question card fields Claude may name", () => {
  it("accepts concentrations, and recognises it by wording", async () => {
    const { questionFields } = await import("@/copilot/questionFields");
    expect(questionFields({ text: "Intent for Apple?", fields: ["concentrations"] })).toEqual(["concentrations"]);
    expect(questionFields({ text: "What does the client intend for the concentrated positions?" })).toEqual(["concentrations"]);
    // Ordered with the brief: before Securities to retain, which a Keep intent adds to.
    expect(questionFields({ text: "x", fields: ["securitiesToRetain", "concentrations"] })).toEqual(["concentrations", "securitiesToRetain"]);
  });

  it("every permitted field opens a working editor on the card", async () => {
    okafor(m, untyped);
    const { QUESTION_FIELDS } = await import("@/copilot/tools");
    const { questionFields } = await import("@/copilot/questionFields");
    expect(QUESTION_FIELDS).toContain("concentrations");
    for (const f of QUESTION_FIELDS) {
      expect(questionFields({ text: "x", fields: [f] }), f).toEqual([f]);
      const html = await card({ text: `Claude's question about ${f}`, fields: [f], about: { accountIds: [OKAFOR_ACC], holdingIds: [AAPL] } });
      expect(html, f).not.toContain('data-testid="question-elsewhere"');
      const b = block(html, f);
      expect(b, f).not.toBeNull();
      expect(b!, f).toMatch(/<(input|select|textarea|button)\b/);
    }
  });

  it("concentrations: the card lists the flagged positions by name, with their intent choices", async () => {
    okafor(m, untyped);
    const html = await card({ text: "What is the client's intent for each concentrated position?", fields: ["concentrations"] });
    const b = block(html, "concentrations")!;
    expect(b.match(/data-testid="concentration-row"/g)).toHaveLength(3);
    const text = textOf(b);
    for (const name of ["Apple Inc.", "NVIDIA Corporation", "Microsoft Corporation"]) expect(text).toContain(name);
    expect(text).not.toContain("Vanguard");
    expect(text).toContain("Keep");
    expect(text).toContain("Reduce gradually");
  });

  it("what is on record, and what a shared copy carries, read each position's intent by name", async () => {
    okafor(m, (s) => {
      untyped();
      s.setDiscoveryAnswer("concentrations", {
        positions: [
          { key: "AAPL", label: "Apple Inc.", intent: "keep", reasons: [] },
          { key: "NVDA", label: "NVIDIA Corporation", intent: "reduce_gradually", reasons: [] },
        ],
      });
    });
    const { answerSummary } = await import("@/components/engagement/questionCardState");
    const rows = { accounts: [], holdings: [] };
    expect(answerSummary(store(m), ["concentrations"], rows)).toEqual([{ field: "concentrations", label: "Concentrated positions", value: "Apple Inc.: Keep; NVIDIA Corporation: Reduce gradually" }]);
    const { buildShare } = await import("@/components/connector/shareBuild");
    const { payloadAnswers, payloadParts } = await import("@/components/engagement/payloadAnswers");
    const built = buildShare(store(m), "s", false);
    expect(JSON.stringify(built.inputs.client.discovery?.concentrations)).not.toMatch(/Apple|NVIDIA/);
    expect(payloadAnswers(payloadParts(built.inputs), "s", ["concentrations"], rows, { holdings: store(m).holdings })).toEqual([
      { field: "concentrations", label: "Concentrated positions", value: "Apple Inc.: Keep; NVIDIA Corporation: Reduce gradually" },
    ]);
  });
});
