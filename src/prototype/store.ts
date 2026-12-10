"use client";

import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import type { CurrencyCode, DiscoveryQuestionId, Holding, Recommendation } from "@/domain/types";
import { recordAnswer, recordReview, questionStatus, type DiscoveryValues } from "@/engines/clientDiscovery";
import { withCostBasis, withTaxTreatment } from "@/engines/taxFacts";
import { contentHash } from "@/engines/snapshotRecord";
import { approveProposal, rebuildGroup, runDecision, type GroupDef, type LimitMode, type ProtoWorkspace, type SimDecision, type ToolTraceEntry } from "./engine";
import { importedWorkspace, PROPOSAL, PROPOSAL_TRIMMED, QUESTION_COST_BASIS, QUESTION_RETAIN } from "./scenario";
import { IRA, pendingDividendHolding, PENDING_LINE_ID } from "./okafor";

// Redesign prototype state. Its own browser key, never the workspace keys (atlas-proposal-engine, the sample's key):
// nothing here reads, writes or replaces an advisor's saved work. Claude, the connector and the server are simulated.

export const PROTO_KEY = "stratovell-prototype-v1";

export type ImportStatus = "none" | "reading" | "failed" | "done";
export type ConnStatus = "not_connected" | "connecting" | "connected" | "expired" | "stopped";
export type ShareStatus = "none" | "sending" | "saved" | "failed";
export type ClaudePhase = "idle" | "reading" | "question" | "proposal" | "blocked";

export interface ClaudeMsg {
  id: string;
  from: "advisor" | "claude" | "tool";
  text: string;
  at: string;
  tone?: "error";
}

export interface SimSettings {
  failNextShare: boolean;
  failNextExtraction: boolean;
  failNextGeneration: boolean;
  expireConnection: boolean;
  secondQuestion: boolean;
  slow: boolean;
  limitMode: LimitMode;
}

export interface ProtoState {
  started: boolean;
  startedAt: string | null;
  updatedAt: string | null;
  lastPath: string | null;
  /** Set when the prototype controls simulate a return after time away. */
  awaySince: string | null;
  ws: ProtoWorkspace;
  imports: { status: ImportStatus; progress: number; error: string | null };
  discrepancy: "open" | "added" | "excluded";
  holdingsConfirmed: boolean;
  discoveryTouched: boolean;
  connection: { status: ConnStatus; at: string | null };
  share: { revision: number; status: ShareStatus; sentAt: string | null; hash: string | null; error: string | null; readRevision: number | null; readAt: string | null };
  claude: { phase: ClaudePhase; question: { id: string; text: string; decides: string; field: DiscoveryQuestionId | "costBasis" } | null; asked: string[]; trace: ToolTraceEntry[]; limitNote: string | null };
  messages: ClaudeMsg[];
  proposal: { strategy: Recommendation | null; groups: GroupDef[]; receivedAt: string | null; approvedAt: string | null; editedAt?: string | null };
  delivery: { status: "none" | "generating" | "failed" | "done"; versionApprovedAt: string | null; generatedAt: string | null; error: string | null };
  stoppedAt: string | null;
  toast: { id: number; text: string; tone: "ok" | "error" | "info" } | null;
  sim: SimSettings;
  panelHidden: boolean;
}

const nowIso = () => new Date().toISOString();
const uid = () => Math.random().toString(36).slice(2, 10);
export const DEFAULT_SIM: SimSettings = { failNextShare: false, failNextExtraction: false, failNextGeneration: false, expireConnection: false, secondQuestion: false, slow: false, limitMode: "proposed" };

function fresh(): Omit<ProtoState, "sim" | "panelHidden"> {
  return {
    started: false,
    startedAt: null,
    updatedAt: null,
    lastPath: null,
    awaySince: null,
    ws: importedWorkspace(nowIso()),
    imports: { status: "none", progress: 0, error: null },
    discrepancy: "open",
    holdingsConfirmed: false,
    discoveryTouched: false,
    connection: { status: "not_connected", at: null },
    share: { revision: 0, status: "none", sentAt: null, hash: null, error: null, readRevision: null, readAt: null },
    claude: { phase: "idle", question: null, asked: [], trace: [], limitNote: null },
    messages: [],
    proposal: { strategy: null, groups: [], receivedAt: null, approvedAt: null, editedAt: null },
    delivery: { status: "none", versionApprovedAt: null, generatedAt: null, error: null },
    stoppedAt: null,
    toast: null,
  };
}

/** What Claude would read: the brief, tax facts, values and cost basis. A change to any of these needs a new share. */
export function shareHash(s: Pick<ProtoState, "ws" | "discrepancy">): string {
  const { ws } = s;
  return contentHash({
    discovery: ws.client.discovery?.answers ? Object.fromEntries(Object.entries(ws.client.discovery.answers).map(([k, v]) => [k, (v as { status?: string })?.status])) : null,
    values: ws.client.discovery ? { ...ws.client.discovery, answers: undefined, reviewedAt: undefined } : null,
    tax: ws.accounts.map((a) => [a.id, a.taxTreatment?.value ?? null]),
    holdings: ws.holdings.map((h) => [h.id, h.nativeMarketValue, h.costBasis ?? null, !!h.costBasisUnknown]),
    d: s.discrepancy,
  });
}

export const shareChanged = (s: ProtoState) => s.share.status === "saved" && s.share.hash !== shareHash(s);

const wait = (ms: number, slow: boolean) => new Promise((r) => setTimeout(r, slow ? ms * 3 : ms));

interface Actions {
  startEngagement: (household: string) => void;
  visit: (path: string) => void;
  uploadStatements: () => Promise<void>;
  resolveDiscrepancy: (how: "added" | "excluded") => void;
  confirmHoldings: () => void;
  setTax: (accountId: string, value: "taxable" | "tax_deferred" | "tax_exempt" | "unknown") => void;
  setCostBasis: (holdingId: string, value: number | "unknown") => void;
  answer: <Q extends DiscoveryQuestionId>(q: Q, value: DiscoveryValues[Q]) => void;
  setWithdrawalCurrency: (c: CurrencyCode) => void;
  connect: () => Promise<void>;
  sendShare: () => Promise<boolean>;
  askClaude: (text?: string) => Promise<void>;
  editLeg: (groupId: string, legIndex: number, amount: number) => void;
  setGroupIncluded: (groupId: string, included: boolean) => void;
  approve: () => void;
  approveVersion: () => void;
  generate: () => Promise<void>;
  stopSharing: () => void;
  notify: (text: string, tone?: "ok" | "error" | "info") => void;
  setSim: (patch: Partial<SimSettings>) => void;
  setPanelHidden: (v: boolean) => void;
  simulateAway: () => void;
  reset: () => void;
  jumpTo: (step: number) => Promise<void>;
}

export type Proto = ProtoState & Actions & { excluded: string[] };

export const useProto = create<Proto>()(
  persist(
    (set, get) => {
      const touch = (patch: Partial<Proto>) => set({ ...patch, updatedAt: nowIso() } as Partial<Proto>);
      const say = (from: ClaudeMsg["from"], text: string, tone?: "error") => set((s) => ({ messages: [...s.messages, { id: uid(), from, text, at: nowIso(), ...(tone ? { tone } : {}) }] }));
      const ws = () => get().ws;
      const setWs = (next: ProtoWorkspace) => touch({ ws: next });

      return {
        ...fresh(),
        sim: DEFAULT_SIM,
        panelHidden: false,
        excluded: [],

        startEngagement: (household) => {
          const base = fresh();
          set({ ...base, started: true, startedAt: nowIso(), updatedAt: nowIso(), ws: { ...base.ws, client: { ...base.ws.client, householdName: household || "Okafor Household" } }, excluded: [] });
        },
        visit: (path) => set({ lastPath: path, awaySince: null }),
        notify: (text, tone = "ok") => set({ toast: { id: Date.now(), text, tone } }),

        uploadStatements: async () => {
          const { sim } = get();
          touch({ imports: { status: "reading", progress: 0, error: null } });
          for (const p of [18, 46, 71, 88]) {
            await wait(450, sim.slow);
            set({ imports: { status: "reading", progress: p, error: null } });
          }
          if (get().sim.failNextExtraction) {
            set({ imports: { status: "failed", progress: 0, error: "Rollover IRA statement: page 3 couldn't be read. Nothing was saved." }, sim: { ...get().sim, failNextExtraction: false } });
            return;
          }
          await wait(400, sim.slow);
          touch({ imports: { status: "done", progress: 100, error: null } });
          get().notify("2 statements read: 12 holdings in 2 accounts");
        },
        resolveDiscrepancy: (how) => {
          const w = ws();
          const holdings = w.holdings.filter((h) => h.id !== PENDING_LINE_ID);
          setWs({ ...w, holdings: how === "added" ? [...holdings, pendingDividendHolding()] : holdings });
          touch({ discrepancy: how });
          get().notify(how === "added" ? "Pending dividend added as cash in the IRA" : "Pending dividend left out; recorded on the import");
        },
        confirmHoldings: () => {
          const w = ws();
          setWs({ ...w, holdings: w.holdings.map((h): Holding => ({ ...h, advisorVerification: "advisor_reviewed" })) });
          touch({ holdingsConfirmed: true });
          get().notify("Holdings confirmed");
        },
        setTax: (accountId, value) => {
          const w = ws();
          setWs({ ...w, accounts: w.accounts.map((a) => (a.id === accountId ? withTaxTreatment(a, value, nowIso()) : a)) });
        },
        setCostBasis: (holdingId, value) => {
          const w = ws();
          setWs({ ...w, holdings: w.holdings.map((h) => (h.id === holdingId ? withCostBasis(h, value, nowIso()) ?? h : h)) });
        },
        answer: (q, value) => {
          const w = ws();
          setWs({ ...w, client: recordAnswer(w.client, q, value, nowIso()) });
          touch({ discoveryTouched: true });
        },
        setWithdrawalCurrency: (c) => {
          const w = ws();
          const cur = w.client.discovery?.liquidity ?? { need: "planned" as const };
          setWs({ ...w, client: recordAnswer(w.client, "liquidity", { ...cur, currency: c }, nowIso()) });
        },

        connect: async () => {
          const { sim } = get();
          touch({ connection: { status: "connecting", at: null } });
          await wait(1600, sim.slow);
          touch({ connection: { status: "connected", at: nowIso() }, stoppedAt: null });
          get().notify("Claude is connected");
        },

        sendShare: async () => {
          const s = get();
          if (s.share.status === "sending") return false; // one submission at a time
          if (s.connection.status !== "connected") {
            set({ share: { ...s.share, status: "failed", error: s.connection.status === "expired" ? "The Claude connection expired. Reconnect, then share again. Your answers are saved." : "Connect Claude first." } });
            return false;
          }
          set({ share: { ...s.share, status: "sending", error: null } });
          await wait(900, s.sim.slow);
          const after = get();
          if (after.sim.failNextShare) {
            set({ share: { ...after.share, status: "failed", error: "Stratovell couldn't reach the server, so nothing was shared. Your answers are saved." }, sim: { ...after.sim, failNextShare: false } });
            return false;
          }
          // Sharing records the advisor's review of the brief they just authorised.
          const w = after.ws;
          const reviewed = { ...w, client: recordReview(w.client, nowIso()) };
          const revision = after.share.revision + 1;
          touch({ ws: reviewed });
          set((x) => ({ share: { revision, status: "saved", sentAt: nowIso(), hash: shareHash({ ws: reviewed, discrepancy: x.discrepancy }), error: null, readRevision: x.share.readRevision, readAt: x.share.readAt } }));
          return true;
        },

        askClaude: async (text) => {
          const s0 = get();
          say("advisor", text ?? (s0.share.revision > 1 ? "I shared an update in Stratovell. Please continue the proposal." : "Please prepare the allocation proposal for the engagement I shared from Stratovell."));
          set({ claude: { ...s0.claude, phase: "reading" } });
          await wait(1100, s0.sim.slow);
          const s = get();
          if (s.sim.expireConnection || s.connection.status === "expired") {
            set({ connection: { status: "expired", at: s.connection.at }, sim: { ...s.sim, expireConnection: false }, claude: { ...s.claude, phase: "blocked" } });
            say("claude", "Stratovell asked me to sign in again before I can read the engagement. Reconnect in Stratovell, then ask me again.", "error");
            return;
          }
          if (s.connection.status !== "connected" || s.share.status !== "saved") {
            set({ claude: { ...s.claude, phase: "blocked" } });
            say("claude", s.connection.status === "stopped" ? "Sharing was stopped in Stratovell, so I can no longer read the engagement." : "I can't see a shared engagement yet. Share it from Stratovell, then ask me again.", "error");
            return;
          }
          set({ share: { ...s.share, readRevision: s.share.revision, readAt: nowIso() } });
          say("tool", `Read update ${s.share.revision} from Stratovell`);
          const now = new Date();
          const decide = (d: SimDecision) => runDecision(s.ws, d, s.sim.limitMode, now);
          const retainReviewed = questionStatus(s.ws.client, "securitiesToRetain") === "reviewed";
          const askBasis = s.sim.secondQuestion && !s.claude.asked.includes("costBasis");
          const pick = !retainReviewed ? { d: QUESTION_RETAIN, field: "securitiesToRetain" as const } : askBasis ? { d: QUESTION_COST_BASIS, field: "costBasis" as const } : null;
          if (pick) {
            const run = decide(pick.d);
            set({ claude: { phase: "question", question: { id: uid(), ...run.question!, field: pick.field }, asked: [...s.claude.asked, pick.field], trace: run.trace, limitNote: null } });
            say("claude", `${pick.d.question!.text} It decides ${pick.d.question!.decides.charAt(0).toLowerCase()}${pick.d.question!.decides.slice(1)} You can answer in Stratovell.`);
            return;
          }
          let run = decide(PROPOSAL);
          let limitNote: string | null = null;
          if (!run.ok) {
            say("tool", `Stratovell refused the first submission: ${run.error}`, "error");
            await wait(900, s.sim.slow);
            run = decide(PROPOSAL_TRIMMED);
            limitNote = "To fit today's 4-leg limit, Claude dropped the IRA group. The result stays further from its proposed mix.";
          }
          if (!run.ok) {
            set({ claude: { ...s.claude, phase: "blocked" } });
            say("claude", `Stratovell refused the proposal: ${run.error}`, "error");
            return;
          }
          const note = run.drafts[0].complianceNote;
          const defs: GroupDef[] = run.groups.map((g) => {
            const src = (limitNote ? PROPOSAL_TRIMMED : PROPOSAL).groups!.find((x) => x.title === g.title)!;
            return rebuildGroup(s.ws, { id: g.id, title: g.title, rationale: g.rationale, legs: src.legs }, note, now);
          });
          set({ claude: { phase: "proposal", question: null, asked: s.claude.asked, trace: run.trace, limitNote }, proposal: { strategy: run.drafts[0], groups: defs, receivedAt: nowIso(), approvedAt: null, editedAt: null }, excluded: [] });
          say("claude", `I proposed a 76 / 21 / 3 mix with ${defs.length} trade group${defs.length === 1 ? "" : "s"}. Review it in Stratovell; nothing is approved until you approve it there.`);
        },

        editLeg: (groupId, legIndex, amount) => {
          const s = get();
          const groups = s.proposal.groups.map((g) => (g.id === groupId ? rebuildGroup(s.ws, { ...g, legs: g.legs.map((l, i) => (i === legIndex ? { ...l, amount } : l)) }, s.proposal.strategy?.complianceNote, new Date()) : g));
          touch({ proposal: { ...s.proposal, groups, approvedAt: null, editedAt: nowIso() } });
        },
        setGroupIncluded: (groupId, included) =>
          set((s) => ({ excluded: included ? s.excluded.filter((x) => x !== groupId) : [...s.excluded, groupId], proposal: { ...s.proposal, approvedAt: null, editedAt: nowIso() } })),
        approve: () => {
          const s = get();
          if (!s.proposal.strategy) return;
          const groups = s.proposal.groups.filter((g) => !s.excluded.includes(g.id));
          touch({ ws: approveProposal(s.ws, s.proposal.strategy, groups, new Date()), proposal: { ...s.proposal, approvedAt: nowIso() } });
          get().notify("Proposal approved");
        },
        approveVersion: () => touch({ delivery: { ...get().delivery, versionApprovedAt: nowIso() } }),
        generate: async () => {
          const s = get();
          touch({ delivery: { ...s.delivery, status: "generating", error: null } });
          await wait(2200, s.sim.slow);
          const after = get();
          if (after.sim.failNextGeneration) {
            set({ delivery: { ...after.delivery, status: "failed", error: "The document service timed out. The approved version is unchanged." }, sim: { ...after.sim, failNextGeneration: false } });
            return;
          }
          touch({ delivery: { ...after.delivery, status: "done", generatedAt: nowIso() } });
          get().notify("Client proposal and advisor record are ready");
        },
        stopSharing: () => {
          touch({ connection: { status: "stopped", at: null }, stoppedAt: nowIso(), share: { ...get().share, status: "none" } });
          get().notify("Sharing stopped. Claude can no longer read this engagement.");
        },

        setSim: (patch) => set((s) => ({ sim: { ...s.sim, ...patch } })),
        setPanelHidden: (v) => set({ panelHidden: v }),
        simulateAway: () => set({ awaySince: new Date(Date.now() - 2 * 86_400_000).toISOString() }),
        reset: () => set({ ...fresh(), sim: DEFAULT_SIM, excluded: [] }),

        jumpTo: async (step) => {
          const a = get();
          a.reset();
          get().startEngagement("Okafor Household");
          // The jump replays the journey with no failures and no delay, then restores the controls as they were.
          const keep = a.sim;
          set({ sim: { ...keep, slow: false, failNextShare: false, failNextExtraction: false, failNextGeneration: false, expireConnection: false, secondQuestion: false } });
          const g = get;
          if (step >= 3) set({ imports: { status: "done", progress: 100, error: null } });
          if (step >= 5) {
            g().resolveDiscrepancy("added");
            g().setTax(IRA, "tax_deferred");
            g().setTax("acc_p_okafor_joint", "taxable");
            g().confirmHoldings();
          }
          if (step >= 6) {
            g().answer("objectives", { primary: "grow_wealth", secondary: ["reduce_concentration"] });
            g().answer("timeHorizon", { years: 15 });
            g().answer("lossWillingness", { level: "moderate" });
            g().answer("lossAbility", { level: "high" });
            g().answer("taxSensitivity", { level: "high" });
            g().answer("income", { need: "none" });
            g().answer("restrictedInvestments", { securities: [] });
          }
          if (step >= 7) g().answer("liquidity", { need: "planned", amount: 15_000, timing: "within_1_year" });
          if (step >= 8) g().setWithdrawalCurrency("USD");
          if (step >= 9) set({ connection: { status: "connected", at: nowIso() } });
          if (step >= 10) await g().sendShare();
          if (step >= 11) await g().askClaude();
          if (step >= 12) g().answer("securitiesToRetain", { securities: [] });
          if (step >= 13) await g().sendShare();
          if (step >= 14) await g().askClaude();
          if (step >= 16) g().approve();
          if (step >= 17) g().approveVersion();
          if (step >= 18) set({ delivery: { ...g().delivery, status: "done", generatedAt: nowIso() } });
          set({ toast: null, sim: keep });
        },
      };
    },
    {
      name: PROTO_KEY,
      storage: createJSONStorage(() => localStorage),
      version: 1,
      partialize: (s) => {
        const { toast, ...rest } = s;
        void toast;
        return rest as unknown as Proto;
      },
      // A page closed mid-action comes back to a state that says so, never to a spinner that never ends.
      onRehydrateStorage: () => (s) => {
        if (!s) return;
        if (s.share.status === "sending") s.share = { ...s.share, status: "failed", error: "The page closed before Stratovell confirmed the update. Your answers are saved: share again." };
        if (s.imports.status === "reading") s.imports = { status: "failed", progress: 0, error: "The page closed while the statements were being read. Nothing was saved." };
        if (s.delivery.status === "generating") s.delivery = { ...s.delivery, status: "failed", error: "The page closed before the documents were ready. The approved version is unchanged." };
        if (s.connection.status === "connecting") s.connection = { status: "not_connected", at: null };
        if (s.claude.phase === "reading") s.claude = { ...s.claude, phase: "idle" };
      },
    }
  )
);

/** The one status phrase for the proposal, used everywhere (finding E). */
export function proposalStatus(s: ProtoState): string {
  if (s.delivery.status === "done") return "Delivered";
  if (s.delivery.versionApprovedAt) return "Ready to deliver";
  if (s.proposal.approvedAt) return "Approved";
  if (s.proposal.strategy && s.proposal.editedAt) return "Awaiting advisor approval";
  if (s.proposal.strategy) return "Draft ready for review";
  if (s.claude.phase === "question") return "Additional information required";
  if (s.share.status === "saved") return "Awaiting Claude";
  return "Not started";
}

/** The recorded Okafor journey, step by step: where each step happens (the controls panel jumps to any of them). */
export const STEPS: { n: number; label: string; path: string }[] = [
  { n: 1, label: "Start a new engagement", path: "/prototype" },
  { n: 2, label: "Upload the brokerage and IRA statements", path: "/prototype/okafor/portfolio" },
  { n: 3, label: "Review the extracted portfolio", path: "/prototype/okafor/portfolio" },
  { n: 4, label: "Resolve an import discrepancy", path: "/prototype/okafor/portfolio" },
  { n: 5, label: "Complete discovery", path: "/prototype/okafor/client" },
  { n: 6, label: "Enter a withdrawal without a currency", path: "/prototype/okafor/client" },
  { n: 7, label: "Resolve it before sharing", path: "/prototype/okafor/proposal" },
  { n: 8, label: "Connect Claude", path: "/prototype/okafor/proposal" },
  { n: 9, label: "Review and authorize what is shared", path: "/prototype/okafor/proposal" },
  { n: 10, label: "Receive a clarifying question", path: "/prototype/okafor/proposal" },
  { n: 11, label: "Answer it in Stratovell", path: "/prototype/okafor/proposal" },
  { n: 12, label: "Share the update", path: "/prototype/okafor/proposal" },
  { n: 13, label: "Receive recommendations", path: "/prototype/okafor/proposal" },
  { n: 14, label: "Compare current and proposed", path: "/prototype/okafor/proposal" },
  { n: 15, label: "Modify and approve", path: "/prototype/okafor/proposal" },
  { n: 16, label: "Resolve delivery requirements", path: "/prototype/okafor/deliver" },
  { n: 17, label: "Generate the proposal and advisor record", path: "/prototype/okafor/deliver" },
  { n: 18, label: "Stop sharing", path: "/prototype/okafor/deliver" },
];
