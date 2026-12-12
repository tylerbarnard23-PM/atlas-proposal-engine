import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { randomBytes } from "node:crypto";
import { load, store, type M } from "./support/allocationFixture";
import { okafor } from "./support/okaforFixture";
import { call, connect, harness, postgresHarness, propose, shareBody, type Harness } from "./support/connectorHarness";
import { shareRevisionIn } from "./support/shareRevision";

// Task 6: one share across a question and its answer. Claude asks at revision 1; the advisor's answer is shared as
// revision 2; Claude returns a proposal (or a second question) at revision 2. The browser's own lookup, draft identity
// and result step run on the real owner bodies, and a lookup answered late can't replace what is shown. Real consent,
// token, owner and MCP handlers: PGlite always, and the CI job's PostgreSQL when STRATOVELL_PG_TEST_URL is set.
// Fictional data; the scripted decision stands in for Claude.

vi.mock("zustand", async (orig) => ({ ...(await orig<typeof import("zustand")>()), create: (await import("./support/liveStore")).liveCreate }));

const T0 = new Date("2026-12-12T16:00:00Z");
const PG_URL = process.env.STRATOVELL_PG_TEST_URL;

function memoryStorage(): Storage {
  const m = new Map<string, string>();
  return {
    get length() {
      return m.size;
    },
    clear: () => m.clear(),
    getItem: (k) => m.get(k) ?? null,
    key: (i) => [...m.keys()][i] ?? null,
    removeItem: (k) => void m.delete(k),
    setItem: (k, v) => void m.set(k, String(v)),
  };
}

type Lookup = import("@/components/connector/shareState").ShareLookup<import("@/components/connector/useConnector").OpenedShare>;

function journey(name: string, open: (start: Date) => Promise<Harness>) {
  describe(`${name}: a question, its answer and the next result through one share`, () => {
    let h: Harness;
    let m: M;
    let owner: string;
    let session: Storage;
    let local: Storage;
    beforeEach(async () => {
      vi.resetModules();
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(T0);
      h = await open(T0);
      m = await load();
      // The planned withdrawal is recorded without its currency: Claude has to ask.
      okafor(m, (s) => s.setDiscoveryAnswer("liquidity", { need: "planned", amount: 150_000, timing: "within_1_year" }));
      owner = randomBytes(32).toString("base64url");
      session = memoryStorage();
      local = memoryStorage();
    });
    afterEach(async () => {
      vi.useRealTimers();
      await h.close();
    });

    /** The browser's lookup of the share's returned draft, exactly as the page makes it. */
    async function lookup(grantId: string, fetch = h.fetch): Promise<Lookup> {
      const { shareLookupOf } = await import("@/components/connector/shareState");
      try {
        const res = await fetch("/api/connector", { method: "POST", body: JSON.stringify({ action: "draft", grant_id: grantId, owner_key: owner }) });
        return shareLookupOf({ status: res.status, body: await res.json().catch(() => null) });
      } catch {
        return shareLookupOf({ thrown: true });
      }
    }
    /** What the page decides for a lookup, given what it shows (the same calls CopilotWorkspace makes). */
    async function step(shown: import("@/components/connector/shareState").ShownResult, grantId: string, l: Lookup) {
      const { shareStateFor, draftKeyOf, shareResultStep } = await import("@/components/connector/shareState");
      const st = store(m);
      const next = shareStateFor(l, { clientId: st.client.id, alternativeId: st.workingDraft.id, sampleMode: false, alternativeIds: st.alternatives.map((a) => a.id) });
      if (next.state === "unchecked") return { step: "unchecked" as const, key: null, revision: 0 };
      expect(["ok", "waiting"]).toContain(next.state);
      const r = l.kind === "ok" ? l.share : null;
      const key = r ? draftKeyOf(grantId, r) : null;
      const revision = r?.decision?.revision ?? 0;
      return { step: shareResultStep(shown, { shareId: grantId, available: next.state === "ok" && !!r?.result, waiting: next.state === "waiting", key, revision, latestRevision: r?.revision ?? 0 }), key, revision, share: r };
    }
    /** Claude reads at the share's current revision and asks, naming the fields the answer goes in. */
    async function ask(token: string, text: string, fields: string[]) {
      await call(h, token, "get_portfolio_overview");
      const scope = await call(h, token, "get_scope_overview");
      const r = await call(h, token, "propose_allocation", { share_revision: shareRevisionIn(scope.text), outcome: "ask_question", headline: "A question before proposing a mix", rationale: "The withdrawal decides how much cash the mix must hold.", question: { text, decides: "How much cash to hold, and when.", fields } });
      expect(r.isError, r.text).toBe(false);
    }
    /** The advisor answers and shares the answer: the consented copy, based on the revision the page last saw. */
    async function shareAnswer(grantId: string, salt: string, base: number) {
      const { authorizeShare, submitShare } = await import("@/components/connector/shareStatus");
      const a = authorizeShare(grantId, await shareBody(m, salt), base);
      return submitShare(a, { fetch: h.fetch, storage: local, session, ownerKey: owner });
    }
    async function unmasked(l: Lookup) {
      const { unmaskShareResult } = await import("@/copilot/connectorMask");
      const { copilotRequest } = await import("@/copilot/request");
      if (l.kind !== "ok" || !l.share.result) throw new Error("no returned draft");
      const r = unmaskShareResult(l.share.result, l.share.engagement, copilotRequest(store(m), "").snapshot, l.share.index);
      if (!r.ok) throw new Error(r.error);
      return r.result as import("@/copilot/agent").CopilotResult & { allocation: import("@/copilot/tools").AllocationRunView };
    }

    it("question at revision 1, answer as revision 2, proposal at revision 2; the late revision-1 lookup is ignored", async () => {
      // Actions added earlier and an approved version are workspace records: nothing in the journey touches them.
      const before = { recommendations: store(m).recommendations, snapshots: store(m).snapshots };
      const { grantId, salt, token } = await connect(h, m, owner);
      await ask(token, "What currency is the planned withdrawal of 150,000 in?", ["liquidity"]);

      const asked = await lookup(grantId);
      const first = await step(null, grantId, asked);
      expect(first).toMatchObject({ step: "show", key: `share:${grantId}@1`, revision: 1 });
      const q = (await unmasked(asked)).allocation;
      expect(q.outcome).toBe("ask");
      // The fields Claude named reach the card, so it opens the withdrawal editor and not a guess from the wording.
      expect(q.question).toMatchObject({ text: "What currency is the planned withdrawal of 150,000 in?", fields: ["liquidity"] });
      const shown = { key: first.key!, shareId: grantId, revision: 1, question: true };

      // The answer: the currency recorded and reviewed on the canonical liquidity answer, then shared.
      store(m).setDiscoveryAnswer("liquidity", { need: "planned", amount: 150_000, currency: "USD", timing: "within_1_year" });
      store(m).recordDiscoveryReview();
      expect(await shareAnswer(grantId, salt, 1)).toMatchObject({ kind: "saved", revision: 2 });

      // Waiting for Claude at revision 2: the answered question stays on the page as answered, not cleared.
      const waiting = await step(shown, grantId, await lookup(grantId));
      expect(waiting.step).toBe("keep_answered");

      // Claude reads revision 2 and proposes. Same share, new revision: the proposal replaces the question.
      const proposed = await propose(h, token);
      expect(proposed.isError, proposed.text).toBe(false);
      const answered = await lookup(grantId);
      const second = await step(shown, grantId, answered);
      expect(second).toMatchObject({ step: "show", key: `share:${grantId}@2`, revision: 2 });
      expect((await unmasked(answered)).allocation.outcome).not.toBe("ask");
      const now = { key: second.key!, shareId: grantId, revision: 2, question: false };

      // The revision-1 body, answered late, can't replace the proposal; the same revision-2 body keeps it.
      expect((await step(now, grantId, asked)).step).toBe("ignore");
      expect((await step(now, grantId, answered)).step).toBe("keep");
      expect(store(m).recommendations).toBe(before.recommendations);
      expect(store(m).snapshots).toBe(before.snapshots);
    });

    it("a second question at revision 2 replaces the first; its answer as revision 3 brings the proposal", async () => {
      const { grantId, salt, token } = await connect(h, m, owner);
      await ask(token, "What currency is the planned withdrawal of 150,000 in?", ["liquidity"]);
      const one = await step(null, grantId, await lookup(grantId));
      store(m).setDiscoveryAnswer("liquidity", { need: "planned", amount: 150_000, currency: "USD", timing: "within_1_year" });
      store(m).recordDiscoveryReview();
      expect(await shareAnswer(grantId, salt, 1)).toMatchObject({ kind: "saved", revision: 2 });

      await ask(token, "Should any of the four holdings be kept whatever the mix?", ["securitiesToRetain"]);
      const l2 = await lookup(grantId);
      const two = await step({ key: one.key!, shareId: grantId, revision: 1, question: true }, grantId, l2);
      expect(two).toMatchObject({ step: "show", key: `share:${grantId}@2`, revision: 2 });
      expect((await unmasked(l2)).allocation.question).toMatchObject({ fields: ["securitiesToRetain"] });

      // Confirming an answer already on file (no securities to retain) is a review, and the review is what is shared.
      store(m).recordDiscoveryReview();
      expect(await shareAnswer(grantId, salt, 2)).toMatchObject({ kind: "saved", revision: 3 });
      expect((await propose(h, token)).isError).toBe(false);
      const three = await step({ key: two.key!, shareId: grantId, revision: 2, question: true }, grantId, await lookup(grantId));
      expect(three).toMatchObject({ step: "show", key: `share:${grantId}@3`, revision: 3 });
    });

    it("a draft lookup that fails isn't read as the share ending; the next lookup recovers the same result", async () => {
      const { grantId, token } = await connect(h, m, owner);
      await ask(token, "What currency is the planned withdrawal of 150,000 in?", ["liquidity"]);
      const ok = await step(null, grantId, await lookup(grantId));
      const shown = { key: ok.key!, shareId: grantId, revision: 1, question: true };
      const down = async () => new Response("upstream unavailable", { status: 503 });
      const thrown = async (): Promise<Response> => {
        throw new TypeError("Failed to fetch");
      };
      expect((await step(shown, grantId, await lookup(grantId, down))).step).toBe("unchecked");
      expect((await step(shown, grantId, await lookup(grantId, thrown))).step).toBe("unchecked");
      expect((await step(shown, grantId, await lookup(grantId))).step).toBe("keep");
      // A share that really ended is reported as ended: that is the one case the page clears.
      await h.fetch("/api/connector", { method: "POST", body: JSON.stringify({ action: "revoke", grant_id: grantId, owner_key: owner }) });
      expect(await lookup(grantId)).toEqual({ kind: "ended" });
    });
  });
}

journey("PGlite", (start) => harness(start));
describe.skipIf(!PG_URL)("real PostgreSQL", () => journey("PostgreSQL", (start) => postgresHarness(start, PG_URL!)));
