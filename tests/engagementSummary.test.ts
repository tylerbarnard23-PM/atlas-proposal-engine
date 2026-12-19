import { describe, expect, it } from "vitest";
import { deletedMarker, type EngagementEntry } from "@/engines/engagements";
import { filterRows, foldText, newEngagementText, summarizeEngagement, type EngagementRow } from "@/engines/engagementSummary";
import { blankWorkspace, STORE_VERSION } from "@/store/blankWorkspace";
import { SEED_ACCOUNTS } from "@/data/seedAccounts";
import { SEED_HOLDINGS } from "@/data/seedHoldings";

// The client list (docs/roadmap/MULTI_CLIENT_MANAGEMENT.md section 6): one row per engagement, summarised from its saved
// workspace text with the same engines the engagement's own screens use. Fictional households only.

const NOW = new Date("2026-12-14T10:00:00Z");

const entry = (over: Partial<EngagementEntry> = {}): EngagementEntry => ({
  id: "eng_aaaaaaaaaaaaaaa1",
  key: "stratovell-engagement:eng_aaaaaaaaaaaaaaa1",
  clientId: "cli_x",
  label: null,
  createdAt: "2026-12-10T09:00:00.000Z",
  archivedAt: null,
  deletedAt: null,
  ...over,
});

function saved(change: (s: ReturnType<typeof blankWorkspace>) => void = () => undefined, version: number = STORE_VERSION) {
  const s = blankWorkspace();
  change(s);
  return JSON.stringify({ state: s, version });
}

describe("a row from a saved workspace", () => {
  it("names a blank client plainly and points it at its statements, with the readiness pill's own text", () => {
    const row = summarizeEngagement(entry(), saved(), { now: NOW });
    expect(row).toMatchObject({ condition: "ok", name: "New client (unnamed)", clientName: null, holdings: 0, accounts: 0, approvedVersions: 0, stage: "client" });
    expect(row.next).toEqual({ label: "Upload the client's statements", href: "/onboarding?e=eng_aaaaaaaaaaaaaaa1" });
    // Final usability task 7: before any account or holding, the pill says where to start, with no count.
    expect(row.pill).toEqual({ tone: "start", text: "Start by adding a statement" });
  });

  it("uses the household name, and the advisor's own label over it, keeping the client's name beside the label", () => {
    const text = saved((s) => {
      s.client = { ...s.client, fullName: "Margaret Lin", householdName: "Lin Household" };
    });
    expect(summarizeEngagement(entry(), text, { now: NOW })).toMatchObject({ name: "Lin Household", clientName: null });
    expect(summarizeEngagement(entry({ label: "Lin — 2027 review" }), text, { now: NOW })).toMatchObject({ name: "Lin — 2027 review", clientName: "Lin Household" });
  });

  it("counts accounts and holdings and opens the next action in that engagement", () => {
    const text = saved((s) => {
      s.client = { ...s.client, fullName: "Jonathan & Helena Blackwell", householdName: "Blackwell Family Office" };
      s.accounts = SEED_ACCOUNTS;
      s.holdings = SEED_HOLDINGS;
    });
    const row = summarizeEngagement(entry(), text, { now: NOW, lastOpenedAt: "2026-12-13T12:00:00.000Z" });
    expect(row).toMatchObject({ condition: "ok", accounts: SEED_ACCOUNTS.length, holdings: SEED_HOLDINGS.length, lastOpenedAt: "2026-12-13T12:00:00.000Z" });
    expect(row.next?.href).toMatch(/[?&]e=eng_aaaaaaaaaaaaaaa1(#|$)/);
    expect(row.accountNames).toContain("Blackwell Family — Taxable Brokerage");
  });

  it("never computes a status it can't stand behind: missing, deleted, unreadable, older and newer workspaces", () => {
    expect(summarizeEngagement(entry(), null, { now: NOW })).toMatchObject({ condition: "missing", pill: null, next: null });
    expect(summarizeEngagement(entry(), deletedMarker("eng_aaaaaaaaaaaaaaa1", NOW.toISOString()), { now: NOW })).toMatchObject({ condition: "deleted", pill: null });
    expect(summarizeEngagement(entry(), "{oops", { now: NOW })).toMatchObject({ condition: "unreadable", pill: null });
    expect(summarizeEngagement(entry(), saved(undefined, 9), { now: NOW })).toMatchObject({ condition: "older", pill: null, next: { href: "/dashboard?e=eng_aaaaaaaaaaaaaaa1" } });
    expect(summarizeEngagement(entry(), saved(undefined, 10), { now: NOW })).toMatchObject({ condition: "older", pill: null });
    expect(summarizeEngagement(entry(), saved(undefined, STORE_VERSION + 1), { now: NOW })).toMatchObject({ condition: "newer", pill: null, next: null });
  });

  it("PR 1: a v11 workspace is read as current, because v12 rewrote nothing, so existing clients keep their status", () => {
    const v11 = summarizeEngagement(entry(), saved((s) => { s.accounts = SEED_ACCOUNTS; s.holdings = SEED_HOLDINGS; }, 11), { now: NOW });
    const v12 = summarizeEngagement(entry(), saved((s) => { s.accounts = SEED_ACCOUNTS; s.holdings = SEED_HOLDINGS; }, 12), { now: NOW });
    expect(v11.condition).toBe("ok");
    expect({ ...v11, searchText: "" }).toEqual({ ...v12, searchText: "" });
  });

  it("marks an archived engagement", () => {
    expect(summarizeEngagement(entry({ archivedAt: "2026-12-12T00:00:00.000Z" }), saved(), { now: NOW }).archived).toBe(true);
  });
});

describe("search and filters", () => {
  const row = (id: string, over: Partial<EngagementRow>): EngagementRow => ({
    ...summarizeEngagement(entry({ id }), saved(), { now: NOW }),
    ...over,
  });
  const rows = [
    row("eng_aaaaaaaaaaaaaaa1", { name: "Zoë Müller", searchText: foldText("Zoë Müller Müller Household Zürich brokerage"), stage: "portfolio", lastOpenedAt: "2026-12-13T09:00:00.000Z" }),
    row("eng_aaaaaaaaaaaaaaa2", { name: "Okafor Household", searchText: foldText("Okafor Household Okafor joint"), stage: "proposal", lastOpenedAt: "2026-12-14T09:00:00.000Z" }),
    row("eng_aaaaaaaaaaaaaaa3", { name: "Reyes", searchText: foldText("Reyes"), stage: "done", archived: true, lastOpenedAt: null, createdAt: "2026-12-01T00:00:00.000Z" }),
  ];
  const base = { query: "", show: "active" as const, stage: "any" as const, sharedOnly: false };

  it("matches names, households and account names without regard to case or accents", () => {
    expect(filterRows(rows, { ...base, query: "zoe MULLER" }, new Set()).map((r) => r.name)).toEqual(["Zoë Müller"]);
    expect(filterRows(rows, { ...base, query: "zurich" }, new Set()).map((r) => r.name)).toEqual(["Zoë Müller"]);
    expect(filterRows(rows, { ...base, query: "joint" }, new Set()).map((r) => r.name)).toEqual(["Okafor Household"]);
  });

  it("shows active engagements by default, most recently opened first; archived and all on request", () => {
    expect(filterRows(rows, base, new Set()).map((r) => r.name)).toEqual(["Okafor Household", "Zoë Müller"]);
    expect(filterRows(rows, { ...base, show: "archived" }, new Set()).map((r) => r.name)).toEqual(["Reyes"]);
    expect(filterRows(rows, { ...base, show: "all" }, new Set()).map((r) => r.name)).toEqual(["Okafor Household", "Zoë Müller", "Reyes"]);
  });

  it("filters by stage and by an active Claude share", () => {
    expect(filterRows(rows, { ...base, stage: "portfolio" }, new Set()).map((r) => r.name)).toEqual(["Zoë Müller"]);
    expect(filterRows(rows, { ...base, sharedOnly: true }, new Set(["eng_aaaaaaaaaaaaaaa2"])).map((r) => r.name)).toEqual(["Okafor Household"]);
  });
});

describe("a new engagement's workspace", () => {
  it("starts a blank client and keeps the firm, advisor, strategies and models of the engagement it was started from", () => {
    const from = saved((s) => {
      s.advisor = { id: "adv_fict", name: "Avery Fictional", email: "avery@example.test", firmName: "Example Wealth Partners" };
      s.client = { ...s.client, id: "cli_okafor", fullName: "Okafor Household" };
      s.holdings = SEED_HOLDINGS;
      s.strategies = [{ id: "str_1" } as never];
      s.models = [{ id: "mdl_1" } as never];
    });
    const made = newEngagementText(from, NOW);
    const state = JSON.parse(made.text) as { state: ReturnType<typeof blankWorkspace>; version: number };
    expect(state.version).toBe(STORE_VERSION);
    expect(made.clientId).toBe(state.state.client.id);
    expect(made.clientId).not.toBe("cli_okafor");
    expect(state.state).toMatchObject({ advisor: { id: "adv_fict", firmName: "Example Wealth Partners" }, holdings: [], accounts: [], strategies: [{ id: "str_1" }], models: [{ id: "mdl_1" }], client: { fullName: "" } });
    expect(state.state.proposal.advisorId).toBe("adv_fict");
  });

  it("starts from defaults when there is nothing to copy, or the source can't be read", () => {
    for (const from of [null, "{oops", deletedMarker("eng_aaaaaaaaaaaaaaa1", NOW.toISOString())]) {
      const made = newEngagementText(from, NOW);
      expect(JSON.parse(made.text)).toMatchObject({ version: STORE_VERSION, state: { holdings: [], client: { id: made.clientId } } });
    }
  });

  it("PR 1: a v11 engagement still lends its advisor, firm, strategies and models; a v10 one doesn't", () => {
    const from = (v: number) => saved((s) => { s.advisor = { id: "adv_fict", name: "Avery Fictional", email: "avery@example.test", firmName: "Example Wealth Partners" }; }, v);
    expect(JSON.parse(newEngagementText(from(11), NOW).text).state.advisor.id).toBe("adv_fict");
    expect(JSON.parse(newEngagementText(from(10), NOW).text).state.advisor.id).not.toBe("adv_fict");
  });
});
