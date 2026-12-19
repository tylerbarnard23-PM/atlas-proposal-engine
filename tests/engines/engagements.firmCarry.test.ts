import { beforeEach, describe, expect, it } from "vitest";
import type { AdvisorProfile } from "@/domain/types";
import { SAMPLE_FIRM_NAME } from "@/domain/branding";
import { SEED_ACCOUNTS } from "@/data/seedAccounts";
import { SEED_HOLDINGS } from "@/data/seedHoldings";
import { SEED_ADVISOR } from "@/data/seedClient";
import { carriedAdvisor, createEngagement, FIRM_ADVISOR_FIELDS, firmSource, keyForEngagement, LAST_ENGAGEMENT_KEY, REGISTRY_KEY, type Registry } from "@/engines/engagements";
import { firmOfWorkspace, newEngagementText } from "@/engines/engagementSummary";
import { SAMPLE_FLAG_KEY, SAMPLE_WORKSPACE_KEY } from "@/engines/sampleSession";
import { newClientAdvisor } from "@/components/clients/clientsData";
import { blankWorkspace, STORE_VERSION } from "@/store/blankWorkspace";
import { restoredState, createBackup } from "@/engines/workspaceBackup";
import { DISCLOSURE_LIBRARY } from "@/domain/disclosureLibrary";

// Final usability task 6 (docs/roadmap/FINAL_USABILITY.md): a new engagement keeps the advisor's firm and advisor
// details, by an explicit allow-list, and nothing of the client it was started after. The fictional sample never lends
// its firm and never receives the advisor's. Fictional households only.

const NOW = new Date("2026-12-17T10:00:00Z");
const PNG_1x1 = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";

const ADVISOR: AdvisorProfile = {
  id: "adv_fict",
  name: "Avery Fictional",
  email: "avery@example.test",
  firmName: "Example Wealth Partners",
  phone: "+1 555 0100",
  logoDataUrl: PNG_1x1,
  accentColor: "#1F3F6E",
  licenseNumbers: ["X-1"],
  jurisdictions: ["US"],
};

type State = ReturnType<typeof blankWorkspace>;

/** The fictional Okafor engagement after a full run: every kind of client data filled in. */
function okafor(advisor: unknown = { ...ADVISOR, privateNote: "not a firm field", clientId: "cli_okafor" }): State {
  const s = blankWorkspace();
  s.advisor = advisor as AdvisorProfile;
  s.client = { ...s.client, id: "cli_okafor", fullName: "Okafor Household (fictional)", householdName: "Okafor Household (fictional)", advisorDiscoveryNotes: "Private note", investmentObjective: "Growth" };
  s.accounts = SEED_ACCOUNTS;
  s.holdings = SEED_HOLDINGS;
  s.recommendations = [{ id: "rec_1" } as never];
  s.sourceDocuments = [{ id: "doc_1" } as never];
  s.insights = [{ id: "ins_1" } as never];
  s.dismissedInsights = ["ins_1"] as never;
  s.snapshots = [{ id: "snap_1", version: 1 } as never];
  s.pdfHistory = [{ id: "pdf_1" } as never];
  s.alternatives = [{ id: "alt_1" } as never];
  s.classifications = [{ id: "cls_1" } as never];
  s.shareSettings = { mode: "security_specific", named: ["h1"] } as never;
  s.fxConfirmation = { at: "x" } as never;
  s.strategies = [{ id: "str_1" } as never];
  s.models = [{ id: "mdl_1" } as never];
  s.approvedList = [{ id: "appr_1" } as never];
  return s;
}

const text = (s: State, version = STORE_VERSION) => JSON.stringify({ state: s, version });

/** Every key outside the firm, compared with a blank workspace (IDs and times aside): nothing of the client is kept. */
function expectNoClientData(state: State) {
  const blank = blankWorkspace();
  const { id: _a, ...client } = state.client;
  const { id: _b, ...blankClient } = blank.client;
  expect(client).toEqual(blankClient);
  for (const k of ["accounts", "holdings", "recommendations", "sourceDocuments", "insights", "dismissedInsights", "snapshots", "pdfHistory", "alternatives", "classifications", "marketDataByIdentifier"] as const)
    expect(state[k], k).toEqual(blank[k]);
  expect(state.shareSettings).toBeUndefined();
  expect(state.fxConfirmation).toBeNull();
  expect(state.workingDraft.memberIds ?? []).toEqual([]);
  expect(state.proposal.recommendationIds).toEqual([]);
}

function memory(seed: Record<string, string> = {}) {
  const data = new Map(Object.entries(seed));
  return {
    data,
    getItem: (k: string) => (data.has(k) ? data.get(k)! : null),
    setItem: (k: string, v: string) => void data.set(k, String(v)),
    removeItem: (k: string) => void data.delete(k),
  };
}

const entry = (id: string, createdAt: string) => ({ id, key: keyForEngagement(id), clientId: `cli_${id.slice(-4)}`, label: null, createdAt, archivedAt: null, deletedAt: null });
const registry = (...entries: ReturnType<typeof entry>[]): Registry => ({ format: "stratovell-engagements", version: 1, entries });

const A = "eng_aaaaaaaaaaaaaaa1";
const B = "eng_bbbbbbbbbbbbbbb2";

describe("the allow-list", () => {
  it("names exactly the advisor and firm-branding fields", () => {
    expect([...FIRM_ADVISOR_FIELDS].sort()).toEqual(["accentColor", "email", "firmName", "id", "jurisdictions", "licenseNumbers", "logoDataUrl", "name", "phone"]);
  });

  it("keeps the allow-listed fields and drops every other key", () => {
    const kept = carriedAdvisor({ ...ADVISOR, privateNote: "x", clientId: "cli_okafor", holdings: [1] });
    expect(kept).toEqual(ADVISOR);
    expect(Object.keys(kept!).every((k) => (FIRM_ADVISOR_FIELDS as readonly string[]).includes(k))).toBe(true);
  });

  it("drops an unsafe logo or accent, and carries nothing without an advisor ID", () => {
    expect(carriedAdvisor({ ...ADVISOR, logoDataUrl: "https://example.test/logo.png", accentColor: "red;" })).toEqual({ ...ADVISOR, logoDataUrl: undefined, accentColor: undefined });
    expect(carriedAdvisor({ name: "No id" })).toBeNull();
    expect(carriedAdvisor(null)).toBeNull();
    expect(carriedAdvisor("adv")).toBeNull();
  });
});

describe("Clients › Upload a statement / Enter manually after Okafor", () => {
  it("keeps exactly the allow-listed firm and advisor fields and no client data", () => {
    const made = newEngagementText(text(okafor()), NOW);
    const state = JSON.parse(made.text).state as State;
    expect(state.advisor).toEqual(ADVISOR);
    expect(Object.keys(state.advisor).sort()).toEqual([...FIRM_ADVISOR_FIELDS].sort());
    expect(state.proposal.advisorId).toBe("adv_fict");
    expect(made.clientId).not.toBe("cli_okafor");
    expectNoClientData(state);
    // The advisor's reference library is kept as before (D2); it holds no client data.
    expect(state).toMatchObject({ strategies: [{ id: "str_1" }], models: [{ id: "mdl_1" }], approvedList: [{ id: "appr_1" }] });
  });

  it("firmOfWorkspace reads only a workspace this build reads as is", () => {
    expect(firmOfWorkspace(text(okafor()))).toEqual(ADVISOR);
    expect(firmOfWorkspace(text(okafor(), 10))).toBeNull();
    expect(firmOfWorkspace("{oops")).toBeNull();
    expect(firmOfWorkspace(null)).toBeNull();
  });
});

describe("which engagement a new client copies its firm from", () => {
  const custom = text(okafor());
  const sampleFirm = (() => {
    const s = blankWorkspace();
    s.advisor = SEED_ADVISOR;
    s.client = { ...s.client, fullName: "Fictional seeded household" };
    return text(s);
  })();

  it("keeps today's order (opened last, then newest) when it carries the advisor's own firm", () => {
    const reg = registry(entry(A, "2026-12-10T00:00:00Z"), entry(B, "2026-12-12T00:00:00Z"));
    const read = (k: string) => (k === keyForEngagement(A) ? custom : k === keyForEngagement(B) ? text({ ...okafor(), advisor: { ...ADVISOR, firmName: "Second Firm" } }) : null);
    expect(firmSource(reg, read, A)?.id).toBe(A);
    expect(firmSource(reg, read, null)?.id).toBe(B);
  });

  it("never lets the fictional sample firm replace the advisor's own", () => {
    // Engagement B (opened last) still carries the seeded sample firm; Okafor (A) carries the advisor's own.
    const reg = registry(entry(A, "2026-12-10T00:00:00Z"), entry(B, "2026-12-12T00:00:00Z"));
    const read = (k: string) => (k === keyForEngagement(A) ? custom : k === keyForEngagement(B) ? sampleFirm : null);
    expect(firmSource(reg, read, B)?.id).toBe(A);
    const made = JSON.parse(newEngagementText(read(firmSource(reg, read, B)!.key), NOW).text).state as State;
    expect(made.advisor.firmName).toBe("Example Wealth Partners");
  });

  it("falls back to today's choice when no engagement carries the advisor's own firm", () => {
    const reg = registry(entry(A, "2026-12-10T00:00:00Z"), entry(B, "2026-12-12T00:00:00Z"));
    const read = (k: string) => (k === keyForEngagement(A) || k === keyForEngagement(B) ? sampleFirm : null);
    expect(firmSource(reg, read, A)?.id).toBe(A);
    expect(firmSource(reg, read, null)?.id).toBe(B);
  });

  it("skips deleted engagements", () => {
    const reg = registry({ ...entry(A, "2026-12-10T00:00:00Z"), deletedAt: "2026-12-11T00:00:00Z" } as never, entry(B, "2026-12-12T00:00:00Z"));
    const read = (k: string) => (k === keyForEngagement(A) ? custom : k === keyForEngagement(B) ? sampleFirm : null);
    expect(firmSource(reg, read, A)?.id).toBe(B);
    expect(firmSource(registry(), read, null)).toBeNull();
  });
});

describe("the fictional sample", () => {
  let mem: ReturnType<typeof memory>;
  beforeEach(() => {
    // The advisor edited the firm while in the sample: the sample's own key holds it, flagged as the sample.
    const sample = blankWorkspace();
    sample.advisor = { ...SEED_ADVISOR, firmName: "Firm typed in the sample" };
    const okaforText = text(okafor());
    const reg = registry(entry(A, "2026-12-10T00:00:00Z"));
    mem = memory({ [SAMPLE_WORKSPACE_KEY]: text(sample), [SAMPLE_FLAG_KEY]: "{}", [REGISTRY_KEY]: JSON.stringify(reg), [keyForEngagement(A)]: okaforText, [LAST_ENGAGEMENT_KEY]: A });
  });

  it("is never the firm source, and a new client leaves its saved workspace untouched", async () => {
    const sampleBefore = mem.getItem(SAMPLE_WORKSPACE_KEY);
    const reg = JSON.parse(mem.getItem(REGISTRY_KEY)!) as Registry;
    const advisor = newClientAdvisor(mem as unknown as Storage, reg);
    expect(advisor?.firmName).toBe("Example Wealth Partners");
    const made = newEngagementText(mem.getItem(firmSource(reg, (k) => mem.getItem(k), A)!.key), NOW);
    const r = await createEngagement({ storage: mem, locks: null, now: () => NOW, newId: () => B }, { workspaceText: made.text, clientId: made.clientId });
    expect(r.ok).toBe(true);
    expect(mem.getItem(SAMPLE_WORKSPACE_KEY)).toBe(sampleBefore);
    expect((JSON.parse(mem.getItem(keyForEngagement(B))!).state as State).advisor.firmName).toBe("Example Wealth Partners");
  });

  it("doesn't lend a firm typed in the sample when the advisor has no engagement", () => {
    expect(newClientAdvisor(mem as unknown as Storage, registry())).toBeNull();
    expect(SEED_ADVISOR.firmName).toBe(SAMPLE_FIRM_NAME);
  });
});

describe("Restore a backup as a new client", () => {
  it("uses the source engagement's allow-listed advisor, not the backup's, unless the advisor chooses it", () => {
    const reg = registry(entry(A, "2026-12-10T00:00:00Z"));
    const mem = memory({ [REGISTRY_KEY]: JSON.stringify(reg), [keyForEngagement(A)]: text(okafor()), [LAST_ENGAGEMENT_KEY]: A });
    const advisor = newClientAdvisor(mem as unknown as Storage, reg);
    expect(advisor).toEqual(ADVISOR);
    const other = blankWorkspace();
    other.advisor = { id: "adv_backup", name: "Backup Advisor", email: "b@example.test", firmName: "Backup Firm" };
    other.client = { ...other.client, fullName: "Reyes (fictional)" };
    const backup = createBackup(other as never, NOW);
    const restored = restoredState(backup, { advisor: advisor!, disclosures: DISCLOSURE_LIBRARY }, { replaceFirm: false });
    expect(restored.advisor).toEqual(ADVISOR);
    expect(restored.client.fullName).toBe("Reyes (fictional)");
    expect(restored.proposal.advisorId).toBe("adv_fict");
  });
});

describe("in-place paths: Load as new client, Start your own", () => {
  it("keep only the allow-listed advisor fields and none of the client's data", async () => {
    const { useAtlasStore } = await import("@/store/useStore");
    const s = useAtlasStore.getState();
    s.setAdvisor({ ...ADVISOR, privateNote: "not a firm field" } as never);
    s.startNewClient();
    const after = useAtlasStore.getState();
    expect(after.advisor).toEqual(ADVISOR);
    expectNoClientData(after as unknown as State);

    s.setAdvisor({ privateNote: "again" } as never);
    useAtlasStore.getState().loadImportedEngagement({ clientName: "Imported (fictional)", accounts: [], holdings: [], sourceDocument: { id: "doc_x", kind: "statement" } } as never);
    const loaded = useAtlasStore.getState();
    expect(loaded.advisor).toEqual(ADVISOR);
    expect(loaded.client.fullName).toBe("Imported (fictional)");
    expect(loaded.recommendations).toEqual([]);
    expect(loaded.snapshots).toEqual([]);
  });
});
