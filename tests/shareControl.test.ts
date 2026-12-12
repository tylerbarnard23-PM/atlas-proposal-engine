import { beforeEach, describe, expect, it, vi } from "vitest";
import * as React from "react";
import { load, store, type M } from "./support/allocationFixture";
import { OKAFOR_ACC, OKAFOR_HOLDINGS, okafor } from "./support/okaforFixture";

// Task 5: the one share control on Stratovell AI. The pre-share checks are resolved in place through the same store
// actions the rest of Stratovell uses (applyFix), and the control shows one next action for each state. Fictional Okafor
// data only; the server's answers come from the ShareView the page lists.

vi.mock("zustand", async (orig) => ({ ...(await orig<typeof import("zustand")>()), create: (await import("./support/liveStore")).liveCreate }));

const NOW = new Date("2026-12-12T12:00:00Z");
const RETAINED = ["Apple Inc.", "NVIDIA Corporation", "Microsoft Corporation"];

function settled(m: M, edit?: Parameters<typeof okafor>[1]) {
  okafor(m, (s) => {
    s.recordAccountTaxTreatment(OKAFOR_ACC, "taxable");
    for (const h of OKAFOR_HOLDINGS) if (h.cls !== "cash") s.recordHoldingCostBasis(h.id, "unknown");
    edit?.(s);
  });
}
const checks = async (m: M) => (await import("@/engines/shareChecks")).shareChecks(store(m), { now: NOW });
const check = async (m: M, id: string) => (await checks(m)).find((c) => c.id === id)!;
const fix = async () => (await import("@/components/connector/shareFix")).applyFix;

let m: M;
beforeEach(async () => {
  vi.resetModules();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  m = await load();
});

describe("resolving the pre-share checks in place", () => {
  it("a withdrawal amount without a currency is fixed by choosing the currency; the amount and timing stay", async () => {
    settled(m, (s) => s.setDiscoveryAnswer("liquidity", { need: "planned", amount: 15_000, timing: "within_1_year" }));
    (await fix())(await check(m, "w_ccy"), { currency: "USD" });
    const ids = (await checks(m)).map((c) => c.id);
    expect(ids).not.toContain("w_ccy");
    expect(ids.filter((id) => id.startsWith("brief_"))).toEqual([]);
    const { answerValue } = await import("@/engines/clientDiscovery");
    expect(answerValue(store(m).client, "liquidity")).toEqual({ need: "planned", amount: 15_000, currency: "USD", timing: "within_1_year" });
  });

  it("the keep-versus-concentration conflict is resolved with one choice", async () => {
    settled(m, (s) => {
      s.setDiscoveryAnswer("objectives", { primary: "grow_wealth", secondary: ["reduce_concentration"] });
      s.setDiscoveryAnswer("securitiesToRetain", { securities: RETAINED });
    });
    (await fix())(await check(m, "retain_conflict"), { resolution: 1 });
    expect((await checks(m)).filter((c) => c.level === "required")).toEqual([]);
  });

  it("an inline answer never records a review that another unreviewed answer was waiting for", async () => {
    settled(m, (s) => s.setDiscoveryAnswer("liquidity", { need: "planned", amount: 15_000, timing: "within_1_year" }));
    store(m).setDiscoveryAnswer("timeHorizon", { years: 9 });
    (await fix())(await check(m, "w_ccy"), { currency: "USD" });
    const left = await checks(m);
    expect(left.map((c) => c.id)).not.toContain("w_ccy");
    expect(left.some((c) => c.fix.kind === "review")).toBe(true);
  });

  it("missing cost basis is recorded as unknown in one step, and stays allowed rather than required", async () => {
    okafor(m, (s) => s.recordAccountTaxTreatment(OKAFOR_ACC, "taxable"));
    const basis = await check(m, "basis");
    expect(basis.level).toBe("unknown_ok");
    (await fix())(basis, { costBasisUnknown: true });
    expect((await checks(m)).map((c) => c.id)).not.toContain("basis");
  });

  it("a missing tax treatment is chosen in place", async () => {
    okafor(m);
    (await fix())(await check(m, `tax_${OKAFOR_ACC}`), { taxTreatment: "taxable" });
    expect((await checks(m)).map((c) => c.id)).not.toContain(`tax_${OKAFOR_ACC}`);
  });
});

// ---------------------------------------------------------------------------------------------------------------------

const later = new Date(NOW.getTime() + 20 * 3600_000).toISOString();
const view = (m: M, over: Record<string, unknown> = {}) => ({
  id: "grant_okafor",
  clientName: "Claude",
  claude: true,
  engagement: { clientId: store(m).client.id, alternativeId: store(m).workingDraft.id, alternativeName: "Working draft", scopeAccountIds: [OKAFOR_ACC], inputRevision: "rev-shared" },
  createdAt: NOW.toISOString(),
  expiresAt: later,
  hasDraft: false,
  revision: 2,
  revisionMode: "tracked",
  sharedAt: NOW.toISOString(),
  contentHash: "h",
  retrieved: null,
  decision: null,
  draftProvenance: null,
  timeline: [
    { kind: "shared", revision: 1, at: NOW.toISOString() },
    { kind: "updated", revision: 2, at: NOW.toISOString() },
  ],
  ...over,
});
async function render(m: M, changed: boolean, over: Record<string, unknown> = {}) {
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { ShareStatus } = await import("@/components/connector/ShareStatus");
  return renderToStaticMarkup(React.createElement(ShareStatus, { view: view(m, over) as never, changed, grantHours: 24, firstPrompt: "first", refresh: () => {}, focus: false, onFocused: () => {}, onEnded: () => {} }));
}
const button = (html: string) => html.match(/<button[^>]*data-testid="proposal-primary"[^>]*>/)?.[0] ?? "";

describe("the share control", () => {
  it("with the withdrawal currency missing, the required item and its fix are shown and Share stays disabled", async () => {
    settled(m, (s) => s.setDiscoveryAnswer("liquidity", { need: "planned", amount: 15_000, timing: "within_1_year" }));
    const html = await render(m, true);
    expect(html).toContain('data-state="changed"');
    expect(html).toMatch(/data-testid="check-w_ccy" data-level="required"/);
    expect(html).toContain('data-testid="fix-withdrawal-currency"');
    expect(button(html)).toContain('disabled=""');
    expect(html).toContain('data-testid="share-blocked-note"');
    expect(html.match(/>Share the update</g)).toHaveLength(1);
  });

  it("with nothing required, the consent box is open and the one Share button waits only for it", async () => {
    settled(m);
    const html = await render(m, true);
    expect(html).toContain('data-testid="share-checks-clear"');
    expect(html).not.toContain('data-testid="share-blocked-note"');
    expect(html.match(/<input[^>]*data-testid="share-consent"[^>]*>/)?.[0]).not.toContain('disabled=""');
  });

  it("a saved update offers Continue in Claude and the history, and no Share button", async () => {
    settled(m);
    const html = await render(m, false);
    expect(html).toContain('data-state="saved"');
    expect(html).toMatch(/Update 2 saved in Stratovell at/);
    expect(html).toContain("Claude has update 2");
    expect(button(html)).not.toContain('disabled=""');
    expect(html).toMatch(/Continue in Claude/);
    expect(html).not.toMatch(/>Share the update</);
    expect(html).toContain('data-testid="share-timeline"');
    // Newest first.
    expect(html.indexOf("Update 2 saved<")).toBeLessThan(html.indexOf("Shared with Claude as update 1"));
  });

  it("a stale proposal is refused with what to ask Claude next", async () => {
    settled(m);
    const html = await render(m, false, { timeline: [...view(m).timeline, { kind: "refused", revision: 2, at: NOW.toISOString(), detail: "stale" }] });
    expect(html).toContain('data-testid="share-notice"');
    expect(html).toMatch(/Ask Claude to read update 2 and propose again/);
  });

  it("the first share's consent page lists the same required items (ShareChecks)", async () => {
    settled(m, (s) => s.setDiscoveryAnswer("liquidity", { need: "planned", amount: 15_000, timing: "within_1_year" }));
    const { renderToStaticMarkup } = await import("react-dom/server");
    const { ShareChecks } = await import("@/components/connector/ShareStatus");
    const html = renderToStaticMarkup(React.createElement(ShareChecks, { checks: await checks(m) }));
    expect(html).toMatch(/data-testid="check-w_ccy" data-level="required"/);
    expect(html).toContain('data-testid="fix-withdrawal-currency"');
  });
});
