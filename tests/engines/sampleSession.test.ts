import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Final usability task 8b (owner finding R11): the built-in sample is the fictional "Harrow household", distinct from
// the fictional Okafor household of the real-Claude run (the clients home called the sample "Okafor household"; its
// people were the Blackwells). Display text only: the sample's keys and record IDs stay, so a saved sample still opens
// as it was saved; its figures are unchanged (tests/valuationFx.test.ts). Fictional data only.

const storage = vi.hoisted(() => {
  const data = new Map<string, string>();
  const s = {
    getItem: (k: string) => (data.has(k) ? data.get(k)! : null),
    setItem: (k: string, v: string) => void data.set(k, String(v)),
    removeItem: (k: string) => void data.delete(k),
    clear: () => data.clear(),
    key: (i: number) => [...data.keys()][i] ?? null,
    get length() {
      return data.size;
    },
  };
  (globalThis as { window?: unknown }).window = { localStorage: s, location: { search: "", href: "http://localhost/", pathname: "/", hash: "" } };
  return s;
});

beforeEach(() => {
  vi.resetModules();
  storage.clear();
});

const NOW = "2026-12-20T12:00:00.000Z";
const OLD_NAME = /blackwell/i;

async function seed() {
  return {
    ...(await import("@/data/seedClient")),
    ...(await import("@/data/seedAccounts")),
    ...(await import("@/data/seedHoldings")),
    ...(await import("@/data/seedRecommendations")),
    ...(await import("@/data/sampleBrief")),
    ...(await import("@/engines/sampleSession")),
  };
}

describe("the sample is the fictional Harrow household", () => {
  it("is named Harrow household, not Okafor, and its people are Harrows", async () => {
    const m = await seed();
    const c = m.sampleClient(NOW);
    expect(c.householdName).toBe("Harrow household");
    expect(m.SEED_HOUSEHOLD.name).toBe("Harrow household");
    for (const name of [c.householdName, c.fullName, c.preferredName, m.SEED_HOUSEHOLD.name]) {
      expect(name).toMatch(/Harrow/);
      expect(name).not.toMatch(/okafor/i);
      expect(name).not.toMatch(OLD_NAME);
    }
    expect(m.SAMPLE_NAME).toBe("Harrow household");
    expect(m.SAMPLE_NAME).not.toMatch(/okafor/i);
  });

  it("no display text of the sample still names the Blackwells", async () => {
    const m = await seed();
    const { useAtlasStore } = await import("@/store/useStore");
    const c = m.sampleClient(NOW);
    const texts = [
      ...m.SEED_ACCOUNTS.map((a) => a.name),
      ...m.SEED_HOLDINGS.flatMap((h) => [h.assetName, h.advisorNotes ?? ""]),
      ...m.SEED_RECOMMENDATIONS.flatMap((r) => [r.title, r.rationale]),
      JSON.stringify(c.discovery ?? {}),
      useAtlasStore.getState().proposal.title,
    ];
    for (const t of texts) expect(t, t).not.toMatch(OLD_NAME);
    expect(useAtlasStore.getState().proposal.title).toBe("Harrow household — 2026 Wealth Proposal");
  });

  it("keeps the sample's keys and record IDs, so nothing saved is orphaned", async () => {
    const m = await seed();
    expect([m.SAMPLE_WORKSPACE_KEY, m.SAMPLE_FLAG_KEY, m.WORKSPACE_KEY]).toEqual(["stratovell-sample-workspace", "stratovell-sample-session", "atlas-proposal-engine"]);
    expect(m.SEED_CLIENT.id).toBe("cli_blackwell");
    expect(m.SEED_HOUSEHOLD.id).toBe("hh_blackwell");
    expect(m.SEED_ACCOUNTS.map((a) => a.id)).toContain("acc_trust_blackwell");
    expect(m.SEED_HOLDINGS.filter((h) => h.accountId === "acc_trust_blackwell")).toHaveLength(2);
    const { useAtlasStore } = await import("@/store/useStore");
    expect(useAtlasStore.getState().proposal.id).toBe("prop_blackwell_2026q2");
  });

  it("the brief's concentrations still name holdings in the sample (the renamed business interest included)", async () => {
    const m = await seed();
    const c = m.sampleClient(NOW);
    const keys = c.discovery?.concentrations?.positions.map((p) => p.key) ?? [];
    expect(keys).toContain("Harrow Biotech Advisors LLC — 60% Equity");
    const names = new Set(m.SEED_HOLDINGS.flatMap((h) => [h.assetName, h.identifier?.value ?? ""]));
    for (const k of keys) expect(names.has(k), k).toBe(true);
  });

  async function row(savedName: string | null) {
    const { renderToStaticMarkup } = await import("react-dom/server");
    const { SampleRowLabel } = await import("@/components/clients/ClientsHome");
    const html = renderToStaticMarkup(React.createElement(SampleRowLabel, { savedName }));
    return { html, text: html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim() };
  }

  it("a browser with no saved sample: the clients home names the sample the Harrow household, marked fictional once", async () => {
    const src = readFileSync(join(__dirname, "..", "..", "src", "components", "clients", "ClientsHome.tsx"), "utf8");
    expect(src).not.toMatch(/Okafor household/);
    const { html, text } = await row(null);
    expect(text).toContain("Harrow household");
    expect(text).not.toMatch(/okafor|blackwell/i);
    expect(html).toContain('data-testid="clients-sample-chip"');
    expect(text.match(/fictional/gi)).toHaveLength(1); // the chip; the text doesn't repeat it (review fix round 1)
  });

  it("a sample saved before the rename: the row names that saved household (never Harrow), still marked as the fictional sample", async () => {
    const { html, text } = await row("Blackwell Family Office");
    expect(text).toContain("Blackwell Family Office");
    expect(text).not.toMatch(/harrow/i);
    expect(html).toContain('data-testid="clients-sample-chip"');
    expect(text.match(/fictional/gi)).toHaveLength(1);
    expect(text).toMatch(/sample/);
  });

  it("the label takes the row's full width on a phone, so it isn't squeezed between the chip and the button", async () => {
    const { html } = await row(null);
    const label = html.match(/<[^>]*data-testid="clients-sample-label"[^>]*>/)?.[0] ?? "";
    expect(label).toMatch(/max-sm:basis-full/);
    expect(html.indexOf('data-testid="clients-sample-chip"')).toBeGreaterThan(html.indexOf('data-testid="clients-sample-label"')); // the chip is inside the label
  });

  it("the clients home passes the saved sample's name, read where it already reads whether this browser is in the sample", () => {
    const src = readFileSync(join(__dirname, "..", "..", "src", "components", "clients", "ClientsHome.tsx"), "utf8");
    expect(src).toMatch(/savedSampleName\(storage\)/);
    expect(src).toMatch(/<SampleRowLabel savedName=\{/);
  });
});

describe("savedSampleName: what the saved sample is called, read without trusting it", () => {
  const blackwell = JSON.stringify({ state: { client: { id: "cli_blackwell", fullName: "Jonathan & Helena Blackwell", preferredName: "The Blackwells", householdName: "Blackwell Family Office" } }, version: 13 });

  it("null when this browser holds no saved sample, even with the advisor's own workspace saved", async () => {
    const { savedSampleName, WORKSPACE_KEY } = await import("@/engines/sampleSession");
    expect(savedSampleName(storage)).toBeNull();
    storage.setItem(WORKSPACE_KEY, blackwell);
    expect(savedSampleName(storage)).toBeNull();
  });

  it("the saved sample's household name, from the sample's own key, whether or not the browser is in the sample now", async () => {
    const { savedSampleName, SAMPLE_WORKSPACE_KEY, SAMPLE_FLAG_KEY } = await import("@/engines/sampleSession");
    storage.setItem(SAMPLE_WORKSPACE_KEY, blackwell);
    expect(savedSampleName(storage)).toBe("Blackwell Family Office");
    storage.setItem(SAMPLE_FLAG_KEY, JSON.stringify({ openedAt: "2026-12-01T12:00:00.000Z" }));
    expect(savedSampleName(storage)).toBe("Blackwell Family Office");
    expect(storage.getItem(SAMPLE_WORKSPACE_KEY)).toBe(blackwell); // read only, never rewritten
  });

  it("null for a saved sample it can't read", async () => {
    const { savedSampleName, SAMPLE_WORKSPACE_KEY } = await import("@/engines/sampleSession");
    storage.setItem(SAMPLE_WORKSPACE_KEY, "{not json");
    expect(savedSampleName(storage)).toBeNull();
    storage.setItem(SAMPLE_WORKSPACE_KEY, JSON.stringify({ state: { client: { householdName: "  " } } }));
    expect(savedSampleName(storage)).toBeNull();
  });
});

describe("a sample saved before the rename still opens as it was saved", () => {
  it("loads from the sample's own key with its saved names and IDs; nothing is rewritten to Harrow", async () => {
    // A genuine save of the seeded household (507048f, v11): the Blackwell names, the sample's IDs.
    const saved = readFileSync(join(__dirname, "..", "fixtures", "workspace-507048f-v11.json"), "utf8");
    storage.setItem("stratovell-sample-session", JSON.stringify({ openedAt: "2026-12-01T12:00:00.000Z" }));
    storage.setItem("stratovell-sample-workspace", saved);
    const { useAtlasStore, SAMPLE_MODE, ACTIVE_STORAGE_KEY } = await import("@/store/useStore");
    const { workspaceLoadFailure } = await import("@/store/workspaceLoad");
    expect(SAMPLE_MODE).toBe(true);
    expect(ACTIVE_STORAGE_KEY).toBe("stratovell-sample-workspace");
    expect(workspaceLoadFailure()).toBeNull();
    const s = useAtlasStore.getState();
    expect(s.hasHydrated).toBe(true);
    expect(s.client.id).toBe("cli_blackwell");
    expect(s.client.fullName).toBe("Jonathan & Helena Blackwell");
    expect(s.accounts.map((a) => a.id)).toContain("acc_trust_blackwell");
    expect(storage.getItem("atlas-proposal-engine")).toBeNull(); // the advisor's key is never written by the sample
  });
});
