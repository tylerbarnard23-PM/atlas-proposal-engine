import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  answerHash,
  answerState,
  answerValue,
  questionStatus,
  recordAnswer,
  recordAnswerState,
  recordReview,
  type DiscoveryFacts,
} from "@/engines/clientDiscovery";
import { staleReason } from "@/components/profile/discoveryGuidance";
import { blankWorkspace } from "@/store/blankWorkspace";
import type { ClientProfile, DiscoveryConcentrations } from "@/domain/types";
import { load, store, type M } from "../support/allocationFixture";
import { AAPL, MSFT, NVDA, OKAFOR_ACC, OKAFOR_HOLDINGS, okafor } from "../support/okaforFixture";

// UI polish PR 5, 8o (docs/roadmap/UI_POLISH_PR5_PREPARATION.md): Keep under Concentrated positions and an entry in
// Securities to retain are one fact. Recording either view updates the other in the same write, so a share never
// carries two instructions for one position. Answers recorded before this change restore unchanged, and a share check
// reports a conflict they already hold. Fictional Okafor data only.

vi.mock("zustand", async (orig) => ({ ...(await orig<typeof import("zustand")>()), create: (await import("../support/liveStore")).liveCreate }));

const T = "2026-12-24T09:00:00.000Z";
const LATER = "2026-12-24T10:00:00.000Z";
type Position = DiscoveryConcentrations["positions"][number];
const pos = (key: string, label: string, intent: Position["intent"], extra: Partial<Position> = {}): Position => ({ key, label, intent, reasons: [], ...extra });
const AAPL_P = pos("AAPL", "Apple Inc.", "keep", { reasons: ["low_cost_basis"] });
const NVDA_P = pos("NVDA", "NVIDIA Corporation", "reduce_gradually");
const MSFT_P = pos("MSFT", "Microsoft Corporation", "reduce_gradually", { reasons: ["employer_stock"], constraints: "Sell after the lock-up ends (fictional)." });
const FACTS: DiscoveryFacts = {
  concentratedPositions: [
    { key: "AAPL", label: "Apple Inc.", pct: 25.5 },
    { key: "NVDA", label: "NVIDIA Corporation", pct: 21.5 },
    { key: "MSFT", label: "Microsoft Corporation", pct: 19 },
  ],
};

const positionsOf = (c: ClientProfile) => answerValue(c, "concentrations")?.positions ?? [];
const intentOf = (c: ClientProfile, key: string) => positionsOf(c).find((p) => p.key === key)?.intent;
const retainOf = (c: ClientProfile) => answerValue(c, "securitiesToRetain")?.securities ?? [];

/** A client with the three Okafor positions recorded (Apple kept, which also put it on the list) and both reviewed. */
function recorded(): ClientProfile {
  let c = blankWorkspace().client;
  c = recordAnswer(c, "concentrations", { positions: [AAPL_P, NVDA_P, MSFT_P] }, T);
  return recordReview(c, T, ["concentrations", "securitiesToRetain"]);
}

describe("8o: Securities to retain updates the concentration instruction", () => {
  it("an entry naming a recorded position makes it Keep, keeping its reasons and constraints, in the same write", () => {
    const before = recorded();
    expect(retainOf(before)).toEqual(["AAPL"]);
    const c = recordAnswer(before, "securitiesToRetain", { securities: ["AAPL", "Microsoft Corporation"] }, LATER);
    expect(intentOf(c, "MSFT")).toBe("keep");
    expect(positionsOf(c).find((p) => p.key === "MSFT")).toMatchObject({ reasons: ["employer_stock"], constraints: "Sell after the lock-up ends (fictional)." });
    expect(intentOf(c, "AAPL")).toBe("keep");
    expect(intentOf(c, "NVDA")).toBe("reduce_gradually");
    expect(c.discovery!.answers.concentrations!.updatedAt).toBe(LATER);
    expect(c.discovery!.answers.securitiesToRetain!.updatedAt).toBe(LATER);
  });

  it("matches the position's key or label, trimmed and ignoring case, and nothing partial", () => {
    expect(intentOf(recordAnswer(recorded(), "securitiesToRetain", { securities: ["AAPL", " msft "] }, LATER), "MSFT")).toBe("keep");
    expect(intentOf(recordAnswer(recorded(), "securitiesToRetain", { securities: ["AAPL", "microsoft corporation"] }, LATER), "MSFT")).toBe("keep");
    expect(intentOf(recordAnswer(recorded(), "securitiesToRetain", { securities: ["AAPL", "Microsoft"] }, LATER), "MSFT")).toBe("reduce_gradually");
  });

  it("a Keep position no entry names any more becomes Undecided; a reduction stays as recorded", () => {
    const c = recordAnswer(recorded(), "securitiesToRetain", { securities: [] }, LATER);
    expect(intentOf(c, "AAPL")).toBe("undecided");
    expect(positionsOf(c).find((p) => p.key === "AAPL")!.reasons).toEqual(["low_cost_basis"]);
    expect(intentOf(c, "MSFT")).toBe("reduce_gradually");
  });

  it("with the portfolio's facts, a concentrated position with no recorded intent is added as Keep; without them nothing is added", () => {
    let c = blankWorkspace().client;
    c = recordAnswer(c, "concentrations", { positions: [AAPL_P] }, T);
    const withFacts = recordAnswer(c, "securitiesToRetain", { securities: ["AAPL", "MSFT"] }, LATER, FACTS);
    expect(positionsOf(withFacts).find((p) => p.key === "MSFT")).toEqual({ key: "MSFT", label: "Microsoft Corporation", intent: "keep", reasons: [] });
    expect(intentOf(withFacts, "NVDA")).toBeUndefined();
    const without = recordAnswer(c, "securitiesToRetain", { securities: ["AAPL", "MSFT"] }, LATER);
    expect(intentOf(without, "MSFT")).toBeUndefined();
  });

  it("records Keep on a concentration question not discussed yet; leaves an Unknown one alone", () => {
    const fresh = recordAnswer(blankWorkspace().client, "securitiesToRetain", { securities: ["Microsoft Corporation"] }, LATER, FACTS);
    expect(answerState(fresh, "concentrations")).toBe("answered");
    expect(positionsOf(fresh)).toEqual([{ key: "MSFT", label: "Microsoft Corporation", intent: "keep", reasons: [] }]);
    const unknown = recordAnswerState(blankWorkspace().client, "concentrations", "unknown", "Client to decide after the tax review (fictional).", T);
    const c = recordAnswer(unknown, "securitiesToRetain", { securities: ["MSFT"] }, LATER, FACTS);
    expect(answerState(c, "concentrations")).toBe("unknown");
    expect(c.discovery!.answers.concentrations).toEqual(unknown.discovery!.answers.concentrations);
  });

  it("writes nothing to the concentration answer when no position changes: its review stays valid", () => {
    const before = recorded();
    const c = recordAnswer(before, "securitiesToRetain", { securities: ["AAPL", "Family farm shares (fictional)"] }, LATER, FACTS);
    expect(c.discovery!.answers.concentrations).toEqual(before.discovery!.answers.concentrations);
    expect(questionStatus(c, "concentrations")).toBe("reviewed");
  });
});

describe("8o: the concentration instruction updates Securities to retain", () => {
  it("Keep adds the position (as before), and changing Keep removes every entry naming it, leaving the others", () => {
    let c = recordAnswer(recorded(), "securitiesToRetain", { securities: ["Apple Inc.", "aapl", "Family farm shares (fictional)"] }, LATER);
    c = recordAnswer(c, "concentrations", { positions: [{ ...AAPL_P, intent: "reduce_now" }, NVDA_P, { ...MSFT_P, intent: "keep" }] }, LATER);
    expect(retainOf(c)).toEqual(["Family farm shares (fictional)", "MSFT"]);
    expect(c.discovery!.answers.securitiesToRetain!.updatedAt).toBe(LATER);
  });

  it("writes nothing to Securities to retain when the list already agrees", () => {
    const before = recorded();
    const c = recordAnswer(before, "concentrations", { positions: [AAPL_P, { ...NVDA_P, intent: "reduce_now" }, MSFT_P] }, LATER);
    expect(c.discovery!.answers.securitiesToRetain).toEqual(before.discovery!.answers.securitiesToRetain);
    expect(questionStatus(c, "securitiesToRetain")).toBe("reviewed");
  });
});

describe("8o: reviews stay strict, and say why they reopened", () => {
  it("the linked answer's review becomes stale, and both explain the change; other answers keep their hashes", () => {
    const before = recorded();
    const c = recordAnswer(before, "securitiesToRetain", { securities: ["AAPL", "Microsoft Corporation"] }, LATER, FACTS);
    expect(questionStatus(c, "concentrations")).toBe("review_stale");
    expect(staleReason(c, "concentrations", FACTS)).toBe(
      "Changed together with Securities to retain: Keep for Apple Inc. and Microsoft Corporation is recorded in both. Check the positions, then confirm them again.",
    );
    expect(staleReason(c, "securitiesToRetain", FACTS)).toBe(
      "Changed together with Concentrated positions: Keep for Apple Inc. and Microsoft Corporation is recorded in both. Check the list, then confirm it again.",
    );
    const removed = recordAnswer(before, "securitiesToRetain", { securities: [] }, LATER, FACTS);
    expect(staleReason(removed, "concentrations", FACTS)).toBe("Changed together with Securities to retain. Check the positions, then confirm them again.");
    expect(answerHash(c, "objectives")).toBe(answerHash(before, "objectives"));
  });
});

// ---------------------------------------------------------------------------
// The store, the share and older data, on the fictional Okafor engagement.
// ---------------------------------------------------------------------------

const NOW = new Date("2026-12-24T12:00:00Z");
const SALT = "0123456789abcdef0123456789abcdef";
let m: M;
beforeEach(async () => {
  vi.resetModules();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  m = await load();
});
afterEach(() => vi.useRealTimers());

/** Okafor with tax facts settled and the three positions recorded as reductions, everything reviewed. */
function okaforReducing() {
  okafor(m, (s) => {
    s.recordAccountTaxTreatment(OKAFOR_ACC, "taxable");
    for (const h of OKAFOR_HOLDINGS) if (h.cls !== "cash") s.recordHoldingCostBasis(h.id, "unknown");
    s.setDiscoveryAnswer("concentrations", { positions: [{ ...AAPL_P, intent: "reduce_gradually" }, NVDA_P, MSFT_P] });
  });
}

async function sharedClient() {
  const { connectorShare } = await import("@/copilot/connectorInputs");
  const { copilotRequest } = await import("@/copilot/request");
  const s = store(m);
  const { inputs } = connectorShare(copilotRequest(s, "").snapshot, { salt: SALT, share: s.shareSettings });
  return JSON.parse(JSON.stringify(inputs)).client as ClientProfile;
}
const checks = async () => (await import("@/engines/shareChecks")).shareChecks(store(m), { now: NOW });
const names = (entry: string, p: Position) => [p.key, p.label].some((x) => x.trim().toLowerCase() === entry.trim().toLowerCase());

describe("8o in the store and the share (the 23 Dec acceptance)", () => {
  it("adding Microsoft to Securities to retain makes it Keep; the next share carries one consistent instruction", async () => {
    okaforReducing();
    store(m).setDiscoveryAnswer("securitiesToRetain", { securities: ["Microsoft Corporation"] });
    expect(intentOf(store(m).client, "MSFT")).toBe("keep");
    store(m).recordDiscoveryReview();
    const shared = await sharedClient();
    const retained = shared.discovery!.securitiesToRetain ?? [];
    const positions = shared.discovery!.concentrations!.positions;
    expect(retained).toHaveLength(1);
    expect(positions.filter((p) => p.intent === "keep")).toHaveLength(1);
    for (const p of positions) expect(p.intent === "keep").toBe(retained.some((e) => names(e, p)));
    expect((await checks()).map((c) => c.id)).not.toContain("keep_conflict");
  });

  it("the store passes the portfolio's facts: a concentrated position with no intent yet is recorded as Keep", async () => {
    okafor(m);
    // The fixture types every holding as a fund; Apple, NVIDIA and Microsoft are single stocks, so they are flagged.
    const stocks = new Set<string>([AAPL, NVDA, MSFT]);
    m.useAtlasStore.setState({ holdings: store(m).holdings.map((h) => (stocks.has(h.id) ? { ...h, assetType: "stock" } : h)) as never });
    const { discoveryFactsOf } = await import("@/engines/complianceEngine");
    const s = store(m);
    expect(discoveryFactsOf(s.holdings, s.fxRates, "USD", s.classifications).concentratedPositions.map((p) => p.key)).toContain("MSFT");
    store(m).setDiscoveryNotDiscussed("concentrations");
    store(m).setDiscoveryAnswer("securitiesToRetain", { securities: ["MSFT"] });
    expect(positionsOf(store(m).client)).toEqual([{ key: "MSFT", label: "Microsoft Corporation", intent: "keep", reasons: [] }]);
  });

  it("answering Claude's question reviews only that answer; the concentration answer is withheld until it is confirmed", async () => {
    okaforReducing();
    store(m).answerReviewed("securitiesToRetain", { securities: ["Microsoft Corporation"] });
    expect(questionStatus(store(m).client, "securitiesToRetain")).toBe("reviewed");
    expect(questionStatus(store(m).client, "concentrations")).toBe("review_stale");
    const shared = await sharedClient();
    expect(shared.discovery!.concentrations).toBeUndefined();
    expect(shared.discovery!.withheldFromShare).toContain("concentrations");
    expect(shared.discovery!.securitiesToRetain).toHaveLength(1);
  });
});

/** A pair recorded before this change: both reviewed, disagreeing (written as older code stored it, with no sync). */
function legacyConflict(retain: string[], positions: Position[]) {
  okaforReducing();
  const c = store(m).client;
  const d = c.discovery!;
  m.useAtlasStore.setState({
    client: {
      ...c,
      discovery: {
        ...d,
        securitiesToRetain: retain,
        concentrations: { positions },
        answers: { ...d.answers, securitiesToRetain: { status: "answered", updatedAt: T }, concentrations: { status: "answered", updatedAt: T } },
      },
    },
  });
  store(m).recordDiscoveryReview();
}

describe("8o: older data", () => {
  it("a share check reports a pair that already disagrees, and either resolution leaves one instruction", async () => {
    for (const pick of [0, 1]) {
      vi.resetModules();
      m = await load();
      legacyConflict(["Microsoft Corporation"], [{ ...AAPL_P, intent: "reduce_gradually" }, NVDA_P, MSFT_P]);
      const check = (await checks()).find((c) => c.id === "keep_conflict");
      expect(check?.level).toBe("required");
      expect(check?.title).toBe("Microsoft Corporation is in Securities to retain, but Concentrated positions records Reduce gradually.");
      expect(check?.resolutions?.map((r) => r.label)).toEqual(["Keep it", "Don't retain it"]);
      for (const [q, v] of check!.resolutions![pick].answers) store(m).setDiscoveryAnswer(q, v as never);
      store(m).recordDiscoveryReview();
      expect((await checks()).map((c) => c.id)).not.toContain("keep_conflict");
      const c = store(m).client;
      if (pick === 0) {
        expect(intentOf(c, "MSFT")).toBe("keep");
        expect(retainOf(c)).toEqual(["Microsoft Corporation"]);
      } else {
        expect(intentOf(c, "MSFT")).toBe("reduce_gradually");
        expect(retainOf(c)).toEqual([]);
      }
    }
  });

  it("reports Keep with no entry the same way, and nothing while one side is unreviewed", async () => {
    legacyConflict([], [{ ...AAPL_P, intent: "keep" }, NVDA_P, MSFT_P]);
    const check = (await checks()).find((c) => c.id === "keep_conflict");
    expect(check?.title).toBe("Apple Inc. is recorded as Keep in Concentrated positions, but isn't in Securities to retain.");
    const d = store(m).client.discovery!;
    m.useAtlasStore.setState({ client: { ...store(m).client, discovery: { ...d, answers: { ...d.answers, concentrations: { status: "answered", updatedAt: LATER } } } } });
    expect((await checks()).map((c) => c.id)).not.toContain("keep_conflict");
  });

  it("a backup holding a disagreeing pair restores with the same answers, hashes and review statuses", async () => {
    legacyConflict(["Microsoft Corporation"], [{ ...AAPL_P, intent: "reduce_gradually" }, NVDA_P, MSFT_P]);
    const before = store(m).client;
    const ids = { disclosureIds: m.DISCLOSURE_LIBRARY.map((d) => d.id) };
    const parsed = m.parseBackup(m.serializeBackup(m.createBackup(store(m), NOW)), ids);
    if (!parsed.ok) throw new Error(parsed.errors.join("; "));
    const restored = m.restoredState(parsed.backup, { advisor: store(m).advisor, disclosures: store(m).disclosures }, { replaceFirm: false }).client;
    for (const q of ["securitiesToRetain", "concentrations"] as const) {
      expect(answerValue(restored, q)).toEqual(answerValue(before, q));
      expect(answerHash(restored, q)).toBe(answerHash(before, q));
      expect(questionStatus(restored, q)).toBe("reviewed");
    }
  });
});
