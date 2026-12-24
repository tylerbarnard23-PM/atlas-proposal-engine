import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as React from "react";
import { createHash, randomBytes } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import type { ApprovedSnapshot } from "@/domain/types";
import { migrate, pgliteSql, type Sql } from "@/server/hosted/db";
import type { ConnectorDeps } from "@/server/connector/connector";
import { ACC, BONDS, CASH, EQUITY, holding, load, portfolio, store, textOf, type M, approveAndShow } from "./support/allocationFixture";
import { chromium } from "./support/fakeChromium";
import { actionShareReferences, referenceMap, referenceWarning, translateReferences, unresolvedReferences } from "@/copilot/shareReferences";
import { shareRevisionIn } from "./support/shareRevision";

vi.mock("puppeteer-core", async () => (await import("./support/fakeChromium")).puppeteerModule);
vi.mock("@/pdf/chromiumPath", async () => (await import("./support/fakeChromium")).chromiumPathModule);
vi.mock("zustand", async (orig) => ({ ...(await orig<typeof import("zustand")>()), create: (await import("./support/liveStore")).liveCreate }));

// #123, the owner's live Claude web test of 663a60d: Claude named holdings in list form ("Holdings 18 and 9",
// "Holdings 1, 2 and 4"), and those reached the client PDF untranslated. These tests take both phrases through the real
// consent, token and MCP handlers (PGlite), the browser's mapping back, advisor review, explicit Add, approval, a saved
// version and the real final-PDF route. Fictional holdings only; no network, no model, no API key.

const ORIGIN = "https://stratovell.test";
const CLAUDE_CB = "https://claude.ai/api/mcp/auth_callback";
const RING = `k1:${Buffer.alloc(32, 9).toString("base64")}`;
const T0 = new Date("2026-12-03T12:00:00Z");

// Twenty distinct fictional holdings in one account, so the share labels them Holding 1 … Holding 20 in this order.
const EXTRA = [
  "Fictional Alder Dividend Fund", // Holding 4
  "Fictional Birch Small-Cap Fund", // 5
  "Fictional Cedar Value Fund", // 6
  "Fictional Dogwood Index Fund", // 7
  "Fictional Elm Quality Fund", // 8
  "Fictional Fir Momentum Fund", // 9
  "Fictional Ginkgo Growth Fund", // 10
  "Fictional Hazel Income Fund", // 11
  "Fictional Ironwood Equity Fund", // 12
  "Fictional Juniper Global Fund", // 13
  "Fictional Kapok Emerging Fund", // 14
  "Fictional Larch Mid-Cap Fund", // 15
  "Fictional Maple Balanced Fund", // 16
  "Fictional Nutmeg Sector Fund", // 17
  "Fictional Oak Digital Asset Trust", // 18
  "Fictional Pine Real Assets Fund", // 19
  "Fictional Quince Tech Fund", // 20
];
const NAME: Record<number, string> = { 1: "Fictional Equity Fund", 2: "Fictional Core Bond Fund", 3: "Cash", ...Object.fromEntries(EXTRA.map((n, i) => [i + 4, n])) };
const ONE_TWO_FOUR = `${NAME[1]}, ${NAME[2]} and ${NAME[4]}`;
const EIGHTEEN_NINE = `${NAME[18]} and ${NAME[9]}`;

let db: PGlite;
let sql: Sql;
let clock: Date;
const env = { STRATOVELL_CONNECTOR: "1", STRATOVELL_PUBLIC_ORIGIN: ORIGIN, DATABASE_URL: "postgres://synthetic@db.invalid/stratovell", STRATOVELL_CREDENTIAL_KEYS: RING };
const deps = (): ConnectorDeps => ({ env, now: () => clock, openSql: async () => sql });
const C = () => import("@/server/connector/connector");
const ownerKey = () => randomBytes(32).toString("base64url");

async function request(m: M) {
  const { copilotRequest } = await import("@/copilot/request");
  return copilotRequest(store(m), "");
}
/** Share as the browser does: masked with a fresh salt, through consent and the token exchange. */
async function share(m: M, key: string) {
  const c = await C();
  const reg = await c.handleRegister(new Request(`${ORIGIN}/api/oauth/register`, { method: "POST", body: JSON.stringify({ client_name: "Claude", redirect_uris: [CLAUDE_CB] }) }), deps());
  const clientId = ((await reg.json()) as { client_id: string }).client_id;
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const { connectorInputs } = await import("@/copilot/connectorInputs");
  const { newShareSalt, shareEngagement } = await import("@/copilot/connectorMask");
  const r = await request(m);
  const salt = newShareSalt();
  const inputs = connectorInputs(r.snapshot, { salt });
  const engagement = shareEngagement(r.context, salt, false);
  const res = await c.handleAuthorizeDecision(
    new Request(`${ORIGIN}/api/oauth/authorize`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: ORIGIN },
      body: JSON.stringify({ client_id: clientId, redirect_uri: CLAUDE_CB, state: "s", code_challenge: challenge, code_challenge_method: "S256", decision: "approve", owner_key: key, inputs, engagement, share_salt: salt }),
    }),
    deps()
  );
  expect(res.status).toBe(200);
  const { redirect, grantId } = (await res.json()) as { redirect: string; grantId: string };
  const code = new URL(redirect).searchParams.get("code")!;
  const t = await c.handleToken(new Request(`${ORIGIN}/api/oauth/token`, { method: "POST", body: new URLSearchParams({ grant_type: "authorization_code", code, code_verifier: verifier, client_id: clientId, redirect_uri: CLAUDE_CB }).toString() }), deps());
  return { grantId, token: ((await t.json()) as { access_token: string }).access_token, outbound: JSON.stringify({ inputs, engagement }) };
}
let rpc = 0;
async function call(token: string, name: string, args: Record<string, unknown> = {}) {
  const res = await (await C()).handleMcp(new Request(`${ORIGIN}/api/mcp`, { method: "POST", headers: { authorization: `Bearer ${token}` }, body: JSON.stringify({ jsonrpc: "2.0", id: ++rpc, method: "tools/call", params: { name, arguments: args } }) }), deps());
  const body = (await res.json()) as { result: { content: { text: string }[]; isError: boolean } };
  return { text: body.result.content.map((x) => x.text).join("\n"), first: body.result.content[0].text, isError: body.result.isError };
}
/** What Claude did in the live test: read the brief and scope, then decide, naming holdings by the share's labels. */
async function claudeProposes(token: string, words: { rationale: string; groupTitle: string; groupRationale: string }) {
  const overview = await call(token, "get_portfolio_overview");
  const scope = await call(token, "get_scope_overview");
  const { scriptedAllocationDecision } = await import("@/copilot/testProvider");
  const brief = (JSON.parse(overview.first) as { client: { client_brief: object } }).client.client_brief;
  const d = scriptedAllocationDecision(brief as never, JSON.parse(scope.first)) as { groups: { title: string; rationale: string }[] } & Record<string, unknown>;
  expect(d.outcome).toBe("propose_changes");
  d.rationale = words.rationale;
  d.groups[0] = { ...d.groups[0], title: words.groupTitle, rationale: words.groupRationale };
  const decision = await call(token, "propose_allocation", { ...d, share_revision: shareRevisionIn(scope.text) });
  expect(decision.isError).toBe(false);
  return { seen: overview.text + scope.text + decision.text };
}
async function returned(m: M, key: string, grantId: string) {
  const res = await (await C()).handleOwner(new Request(`${ORIGIN}/api/connector`, { method: "POST", headers: { "content-type": "application/json", origin: ORIGIN }, body: JSON.stringify({ action: "draft", owner_key: key, grant_id: grantId }) }), deps());
  const o = (await res.json()) as { result: import("@/copilot/agent").CopilotResult; engagement: never };
  const { unmaskShareResult } = await import("@/copilot/connectorMask");
  const mapped = unmaskShareResult(o.result, o.engagement, (await request(m)).snapshot);
  if (!mapped.ok) throw new Error(mapped.error);
  return { raw: o.result, result: mapped.result };
}
/** The advisor's review card for a returned draft, as Stratovell AI shows it. */
async function reviewCard(m: M, r: import("@/copilot/agent").CopilotResult) {
  const { AllocationProposal } = await import("@/components/copilot/AllocationProposal");
  return textOf(m.renderToStaticMarkup(React.createElement(AllocationProposal, { result: r as never, stale: false, existing: new Set<string>(), addedHere: new Set<string>(), onAdd: () => {}, onDiscard: () => {}, note: null })));
}
/** The real final-PDF route (Chromium faked): the HTML it printed, for its text. */
async function finalPdf(snapshot: ApprovedSnapshot) {
  const { POST } = await import("@/app/api/proposals/[id]/generate-pdf/route");
  chromium.reset();
  const res = await POST(new Request(`${ORIGIN}/api/proposals/p1/generate-pdf?variant=final`, { method: "POST", body: JSON.stringify({ snapshot: JSON.parse(JSON.stringify(snapshot)), timeZone: "UTC" }) }), { params: Promise.resolve({ id: "p1" }) });
  expect(res.status, res.status === 200 ? "" : await res.clone().text()).toBe(200);
  const bytes = new Uint8Array(await res.arrayBuffer());
  expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe("%PDF-");
  return textOf(chromium.html.join(""));
}
/** The fictional engagement with seventeen more distinct holdings, all in the one account in scope. */
async function twentyHoldings() {
  const m = await load();
  portfolio(m, "cash_and_caution");
  m.useAtlasStore.setState({ holdings: [...store(m).holdings, ...EXTRA.map((n, i) => holding(`h_ref_${i + 4}`, n, i % 2 ? "fixed_income" : "equity", 1_000 + i * 10))] as never });
  // The share numbers holdings in the workspace's order: check the fixture's assumption.
  expect(store(m).holdings.map((h) => h.id).slice(0, 3)).toEqual([EQUITY, BONDS, CASH]);
  return m;
}

beforeEach(async () => {
  vi.resetModules();
  chromium.reset();
  db = new PGlite();
  sql = pgliteSql(db as never);
  await migrate(sql);
  clock = T0;
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(T0);
});
afterEach(async () => {
  vi.useRealTimers();
  await db.close();
});

describe("translateReferences: lists named by the share's labels", () => {
  const map = referenceMap([
    ...Object.entries(NAME).map(([n, real]) => [`Holding ${n}`, real] as [string, string]),
    ["Account 2", "Fictional Family Trust"],
    ["Account 10", "Fictional Retirement Account"],
    ["Proposed investment 1", "Fictional New Fund"],
  ]);
  const t = (s: string) => translateReferences(s, map);

  it("both live-test phrases: every name, in the order written", () => {
    expect(t("Holdings 18 and 9 have no recorded cost basis.")).toEqual({ text: `${EIGHTEEN_NINE} have no recorded cost basis.`, ambiguous: [] });
    expect(t("Holdings 1, 2 and 4 make up most of the account.")).toEqual({ text: `${ONE_TWO_FOUR} make up most of the account.`, ambiguous: [] });
    // The order is the order written, not the label order.
    expect(t("Holdings 9 and 18.").text).toBe(`${NAME[9]} and ${NAME[18]}.`);
  });

  it("keeps punctuation, separators and unrelated numbers", () => {
    expect(t("Holdings 1, 2, and 4 (USD 942,000 in 2026); Holding 1 alone is worth $350,000.").text).toBe(`${NAME[1]}, ${NAME[2]}, and ${NAME[4]} (USD 942,000 in 2026); ${NAME[1]} alone is worth $350,000.`);
    expect(t("Holding 18 ($181,760) is 25% of the crypto sleeve.").text).toBe(`${NAME[18]} ($181,760) is 25% of the crypto sleeve.`);
    expect(t("Trim Holdings 3 & 4 or Holdings 5 or 6: Holding 9 ($181,760).").text).toBe(`Trim ${NAME[3]} & ${NAME[4]} or ${NAME[5]} or ${NAME[6]}: ${NAME[9]} ($181,760).`);
    expect(t("Accounts 2 and 10, in 2026.").text).toBe("Fictional Family Trust and Fictional Retirement Account, in 2026.");
    expect(t("Holdings 18 and 9.\nHoldings 1, 2 and 4!").text).toBe(`${EIGHTEEN_NINE}.\n${ONE_TWO_FOUR}!`);
    // Other label families are left to the generic replacement; a longer label is never cut ("Holding 1" in "Holding 12").
    expect(t("Proposed investment 1 replaces Holding 12.").text).toBe(`Proposed investment 1 replaces ${NAME[12]}.`);
  });

  it("an ambiguous reference is never guessed: left exactly as written and reported", () => {
    const cases: [string, string][] = [
      ["Holdings 2 and 99 are concentrated.", "Holdings 2 and 99"],
      ["Holdings 1–3 are equity.", "Holdings 1–3"],
      ["Holdings 1 to 3 are equity.", "Holdings 1 to 3"],
      ["Holding 1.5 is not a label.", "Holding 1.5"],
      ["Holdings 18 and 9,000 shares.", "Holdings 18 and 9,000"],
      ["Holding 4% of the portfolio in cash.", "Holding 4%"],
      ["holdings 5 years ago looked different.", "holdings 5"],
      ["Account 7 was closed.", "Account 7"],
      // Codex's re-review of a95512b: each was part-translated, or read as a list, with no warning.
      ["Trim Holdings 1/2 by 5%", "Holdings 1/2"],
      ["Compare Holdings 1 and 2 and 4", "Holdings 1 and 2 and 4"],
      ["Holdings 1,002 shares", "Holdings 1,002"],
      // A number run straight after a singular reference is read with it, never as a label plus loose text.
      ["Holding 18, 25% of the crypto sleeve, stays.", "Holding 18, 25%"],
      ["Holding 1, 2 and 4 are equity.", "Holding 1, 2 and 4"],
      ["Holdings 1,2 and 4 are equity.", "Holdings 1,2 and 4"],
      ["Holding 12abc is not a label.", "Holding 12"],
    ];
    for (const [input, flagged] of cases) {
      const r = t(input);
      // Never part-translated: the whole text is exactly as written, and no name appears in it.
      expect(r.text, input).toBe(input);
      expect(r.ambiguous, input).toEqual([flagged]);
      // Recommendations reads the same complete phrase as review does.
      expect(unresolvedReferences(input), input).toEqual([flagged]);
      expect(actionShareReferences({ title: "", rationale: input, origin: { kind: "connector" } }), input).toEqual([flagged]);
    }
    // One sentence can hold both: the clear one translated, the unclear one kept and reported.
    expect(t("Holdings 18 and 9 stay; Holdings 2 and 99 need a look.")).toEqual({ text: `${EIGHTEEN_NINE} stay; Holdings 2 and 99 need a look.`, ambiguous: ["Holdings 2 and 99"] });
  });

  it("review and Recommendations show the same complete warning", () => {
    const one = referenceWarning(["Holdings 1 to 3"]);
    expect(one.lead).toBe("Check before approving:");
    expect(one.detail).toBe("\u201cHoldings 1 to 3\u201d names a holding or account by the Claude share's labels in a way Stratovell couldn't match safely, so it is left exactly as written. Edit the action's text on the Proposal screen to name it before it reaches the proposal.");
    expect(referenceWarning(["Holdings 1/2", "Holdings 1,002"]).detail).toMatch(/^\u201cHoldings 1\/2\u201d, \u201cHoldings 1,002\u201d name holdings or accounts .* so they are left exactly as written\. .* name them before they reach the proposal\.$/);
    // The Recommendations helper returns the phrase review reported, whole (it used to return only "Holdings 1").
    const text = "Holdings 1 to 3 are concentrated.";
    expect(actionShareReferences({ title: "", rationale: text, origin: { kind: "connector" } })).toEqual(t(text).ambiguous);
  });

  it("only a draft returned through Use in Claude (or its labelled test client) is checked on Recommendations", () => {
    const text = { title: "Trim Holdings 2 and 99", rationale: "Holding 99 again; Holdings 2 and 99." };
    expect(actionShareReferences({ ...text, origin: { kind: "connector" } })).toEqual(["Holdings 2 and 99", "Holding 99"]);
    expect(actionShareReferences({ ...text, origin: { kind: "example", source: "test_client" } })).toEqual(["Holdings 2 and 99", "Holding 99"]);
    expect(actionShareReferences({ ...text, origin: { kind: "claude" } })).toEqual([]);
    expect(actionShareReferences({ ...text, origin: { kind: "example", source: "scripted" } })).toEqual([]);
    expect(actionShareReferences(text)).toEqual([]);
    expect(unresolvedReferences(`${EIGHTEEN_NINE} stay.`)).toEqual([]);
  });
});

describe("both phrases, end to end: share → Claude's draft → advisor review → Add → approval → final PDF", () => {
  it("the client PDF names the investments in order; an ambiguous later draft is flagged and leaves the approved version unchanged", async () => {
    const m = await twentyHoldings();
    const key = ownerKey();
    const s1 = await share(m, key);
    const words = {
      rationale: "Holdings 18 and 9 have no recorded cost basis, so they are left for a review in 2027.",
      groupTitle: "Raise cash from Holding 1",
      groupRationale: "Holdings 1, 2 and 4 hold 95% of the account; Holding 1 alone is worth $350,000, so the cash comes from it.",
    };
    const claude = await claudeProposes(s1.token, words);
    // Outbound stays anonymized: no real holding, account or client name, nor any real ID, leaves the browser or the tools.
    for (const never of [...Object.values(NAME).filter((n) => n !== "Cash"), "Fictional Taxable Account", "Fictional Allocation Client", ACC, EQUITY, BONDS, "h_ref_18"]) {
      expect(s1.outbound, never).not.toContain(never);
      expect(claude.seen, never).not.toContain(never);
    }
    expect(claude.seen).toContain("Holding 18");

    // Advisor review: names in order, nothing flagged; the share's labels are gone.
    const { raw, result } = await returned(m, key, s1.grantId);
    expect(JSON.stringify(raw)).toContain("Holdings 1, 2 and 4"); // what came back, before the browser maps it
    expect(result.unresolvedReferences).toBeUndefined();
    const card = await reviewCard(m, result);
    expect(card).toContain(`${EIGHTEEN_NINE} have no recorded cost basis, so they are left for a review in 2027.`);
    expect(card).toContain(`${ONE_TWO_FOUR} hold 95% of the account; ${NAME[1]} alone is worth $350,000`);
    expect(card).not.toMatch(/Holdings? \d/);
    expect(card).not.toContain("Check these references");

    // Explicit Add, then approval: the actions carry the translated text.
    const legs = result.allocation!.groups.flatMap((g) => g.legIds);
    const chosen = result.drafts.filter((d) => d.id === result.allocation!.strategyDraftId || legs.includes(d.id));
    expect(store(m).acceptAgentDrafts(chosen, result.context)).toMatchObject({ ok: true });
    expect(store(m).recommendations.every((r) => !r.approvedByAdvisor)).toBe(true);
    expect(store(m).recommendations.flatMap((r) => actionShareReferences(r))).toEqual([]);
    approveAndShow(m, store(m).recommendations.map((r) => r.id));
    const v1 = store(m).approveVersion("Fictional approval of the returned mix.");
    if (!v1.ok) throw new Error(v1.failing.join("; "));
    const frozen = JSON.stringify(v1.snapshot);
    expect(frozen).toContain(EIGHTEEN_NINE);
    expect(frozen).toContain(ONE_TWO_FOUR);

    // The final PDF, through the real route: both lists named, in order, with the punctuation and numbers intact.
    const pdf = await finalPdf(v1.snapshot);
    expect(pdf).toContain(v1.snapshot.fingerprint);
    expect(pdf).toContain(`${EIGHTEEN_NINE} have no recorded cost basis, so they are left for a review in 2027.`);
    // UI polish PR 4 (8g): the group's sentence holds Claude's own total (95%), which Stratovell can't match, so the
    // client PDF leaves it out until the advisor edits it. Its held copy came back translated like the reason itself.
    const held = `${ONE_TWO_FOUR} hold 95% of the account; ${NAME[1]} alone is worth $350,000, so the cash comes from it.`;
    expect(result.figures.unsupported).toContain("95%");
    expect(v1.snapshot.inputs.recommendations.filter((r) => r.heldSentences?.includes(held)).length).toBeGreaterThan(0);
    expect(pdf).not.toContain("hold 95% of the account");
    expect(pdf).not.toMatch(/Holdings? \d/);
    expect(frozen).not.toMatch(/Holdings? \d/);

    // A second share: the approved actions go out as recorded actions only, with share labels and no names.
    clock = new Date(T0.getTime() + 60_000);
    vi.setSystemTime(clock);
    const s2 = await share(m, key);
    for (const never of [EIGHTEEN_NINE, ONE_TWO_FOUR, NAME[18], "have no recorded cost basis", "Raise cash from"]) expect(s2.outbound, never).not.toContain(never);
    await claudeProposes(s2.token, {
      rationale: "Holdings 2 and 99 are concentrated; Holdings 18 and 9 stay as they are. Compare Holdings 1 and 2 and 4.",
      groupTitle: "Raise cash from Holding 1",
      groupRationale: "Trim Holdings 1/2 by 5%; Holdings 1,002 shares; Holdings 1 to 3 fund the withdrawal.",
    });
    const second = (await returned(m, key, s2.grantId)).result;
    // The clear list is translated; each ambiguous one is left as written and reported for the advisor.
    const flagged = ["Holdings 2 and 99", "Holdings 1 and 2 and 4", "Holdings 1/2", "Holdings 1,002", "Holdings 1 to 3"];
    expect(new Set(second.unresolvedReferences)).toEqual(new Set(flagged));
    const card2 = await reviewCard(m, second);
    expect(card2).toContain(`Holdings 2 and 99 are concentrated; ${EIGHTEEN_NINE} stay as they are. Compare Holdings 1 and 2 and 4.`);
    expect(card2).toContain("Trim Holdings 1/2 by 5%; Holdings 1,002 shares; Holdings 1 to 3 fund the withdrawal.");
    const w = referenceWarning(second.unresolvedReferences!);
    expect(card2).toContain(`${w.lead} ${w.detail}`);
    // No part-translation anywhere in what the advisor reviews: no name next to a label it was split from.
    expect(card2).not.toMatch(new RegExp(`${NAME[1]}/|${NAME[1]},${NAME[2]}|${NAME[1]} and ${NAME[2]} and 4|${NAME[1]} to 3`));

    // Added (still unapproved): Recommendations reports the same complete phrases, from the actions' own text.
    const legs2 = second.allocation!.groups.flatMap((g) => g.legIds);
    const chosen2 = second.drafts.filter((d) => d.id === second.allocation!.strategyDraftId || legs2.includes(d.id));
    expect(store(m).acceptAgentDrafts(chosen2, second.context)).toMatchObject({ ok: true });
    const onRecs = store(m).recommendations.filter((r) => chosen2.some((d) => d.id === r.id)).flatMap((r) => actionShareReferences(r));
    expect(new Set(onRecs)).toEqual(new Set(flagged));

    // The approved version is unchanged, and so is its PDF.
    expect(JSON.stringify(store(m).snapshots.find((x) => x.id === v1.snapshot.id))).toBe(frozen);
    vi.setSystemTime(T0); // rendered at the same moment, so only the version's own content could differ
    expect(await finalPdf(JSON.parse(frozen))).toBe(pdf);
  });
});
