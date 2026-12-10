"use client";

import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import type { CurrencyCode, DiscoveryQuestionId, Holding, Recommendation } from "@/domain/types";
import { answerHash, answerValue, QUESTIONS, recordAnswer, recordReview, questionStatus, type DiscoveryValues } from "@/engines/clientDiscovery";
import { withCostBasis, withTaxTreatment } from "@/engines/taxFacts";
import { contentHash } from "@/engines/snapshotRecord";
import { approveProposal, briefText, deliveryKey, readinessOf, rebuildGroup, reReviewStrategy, runDecision, shareChecks, staleChanges, supersede, type GroupDef, type LimitMode, type ProtoWorkspace, type SimDecision, type ToolTraceEntry } from "./engine";
import { CASH_COVERS, importedWorkspace, PROPOSAL, PROPOSAL_CASH, PROPOSAL_KEEP, QUESTION_COST_BASIS, QUESTION_RETAIN, QUESTION_WITHDRAWAL, weightsText } from "./scenario";
import { IRA, pendingDividendHolding, PENDING_LINE_ID } from "./okafor";

// Redesign prototype state. Its own browser key, never the workspace keys (atlas-proposal-engine, the sample's key):
// nothing here reads, writes or replaces an advisor's saved work. Claude, the connector and the server are simulated.

export const PROTO_KEY = "stratovell-prototype-v1";
const PROTO_VERSION = 3;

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
  /** The server saves the update but its confirmation never reaches the browser. */
  dropAck: boolean;
  /** Claude asks, after the first share, which currency the withdrawal is in. */
  askCurrency: boolean;
  failNextExtraction: boolean;
  failNextGeneration: boolean;
  expireConnection: boolean;
  secondQuestion: boolean;
  slow: boolean;
  limitMode: LimitMode;
}

/** The question Claude asked, and the update it was reading when it asked. */
export interface ClaudeQuestion {
  id: string;
  text: string;
  decides: string;
  field: DiscoveryQuestionId | "costBasis";
  askedRevision: number;
}

/**
 * One event in the sharing timeline. The four tracked stages of a share are submitted (the browser sent it), saved (the
 * server acknowledged a revision), read (Claude's connector retrieved it) and decision (Claude returned a decision).
 */
export type TimelineKind = "submitted" | "saved" | "deduplicated" | "unconfirmed" | "failed" | "blocked" | "read" | "question" | "decision" | "refused" | "approved" | "reviewed" | "version" | "generated" | "reprinted" | "stopped";
export interface TimelineEvent {
  id: string;
  at: string;
  kind: TimelineKind;
  text: string;
}

/** An approved version: frozen when approved, reprinted exactly as approved (production: approvedSnapshot). */
export interface Version {
  n: number;
  approvedAt: string;
  generatedAt: string | null;
  /** deliveryKey of the workspace it froze. */
  key: string;
  title: string;
  withdrawal: string;
  mix: string;
  trades: number;
  snapshot: ProtoWorkspace;
  /** The sharing history as it stood when the version was approved: its advisor record never shows later updates. */
  sharing: VersionSharing;
}

export interface VersionSharing {
  /** Updates saved by Stratovell at approval. */
  updates: number;
  /** The update Claude's proposal was decided from. */
  decidedFrom: number | null;
  readRevision: number | null;
  events: TimelineEvent[];
}

const SHARING_KINDS: TimelineKind[] = ["saved", "deduplicated", "read", "question", "decision", "refused", "stopped"];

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
  /**
   * What the browser knows was saved. hash and snapshot: the copy the advisor authorized for the confirmed update (what
   * Claude last received). answered: Claude's questions whose answers a confirmed update carried. pendingKey: the
   * idempotency key of the update being sent or retried.
   */
  share: {
    revision: number;
    status: ShareStatus;
    sentAt: string | null;
    hash: string | null;
    snapshot: ProtoWorkspace | null;
    answered: string[];
    error: string | null;
    readRevision: number | null;
    readAt: string | null;
    pendingKey: string | null;
  };
  /** The simulated Stratovell server's share record: its revision, the key of the update it last saved, that update, and the questions it answered. */
  server: { revision: number; key: string | null; ws: ProtoWorkspace | null; answered: string[] };
  claude: {
    phase: ClaudePhase;
    question: ClaudeQuestion | null;
    asked: string[];
    trace: ToolTraceEntry[];
    limitNote: string | null;
    /** The update Stratovell last refused a decision for: Claude doesn't resubmit until the engagement changes. */
    refused: { revision: number; error: string } | null;
  };
  messages: ClaudeMsg[];
  timeline: TimelineEvent[];
  proposal: {
    strategy: Recommendation | null;
    groups: GroupDef[];
    receivedAt: string | null;
    approvedAt: string | null;
    editedAt?: string | null;
    /** The update the proposal was decided from. */
    fromRevision?: number | null;
    /** The brief as approved, to say what changed since (display only). */
    approvedBrief?: Record<string, string | null> | null;
    /** Weights as the advisor reads them ("76 / 21 / 3"). */
    weights?: string | null;
  };
  /** Generation of the latest version's documents. */
  delivery: { status: "none" | "generating" | "failed" | "done"; error: string | null };
  versions: Version[];
  stoppedAt: string | null;
  toast: { id: number; text: string; tone: "ok" | "error" | "info" } | null;
  sim: SimSettings;
  panelHidden: boolean;
}

const nowIso = () => new Date().toISOString();
const uid = () => Math.random().toString(36).slice(2, 10);
export const DEFAULT_SIM: SimSettings = { failNextShare: false, dropAck: false, askCurrency: false, failNextExtraction: false, failNextGeneration: false, expireConnection: false, secondQuestion: false, slow: false, limitMode: "proposed" };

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
    share: { revision: 0, status: "none", sentAt: null, hash: null, snapshot: null, answered: [], error: null, readRevision: null, readAt: null, pendingKey: null },
    server: { revision: 0, key: null, ws: null, answered: [] },
    claude: { phase: "idle", question: null, asked: [], trace: [], limitNote: null, refused: null },
    messages: [],
    timeline: [],
    proposal: { strategy: null, groups: [], receivedAt: null, approvedAt: null, editedAt: null, fromRevision: null, approvedBrief: null, weights: null },
    delivery: { status: "none", error: null },
    versions: [],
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
  /** Shares the engagement as it stands now. answering: the id of Claude's open question this update answers or confirms. */
  sendShare: (what?: string, opts?: { answering?: string }) => Promise<boolean>;
  askClaude: (text?: string) => Promise<void>;
  editLeg: (groupId: string, legIndex: number, amount: number) => void;
  setGroupIncluded: (groupId: string, included: boolean) => void;
  approve: () => void;
  reReview: (note: string) => boolean;
  approveVersion: () => boolean;
  generate: () => Promise<void>;
  reprint: (n: number) => void;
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
      const log = (kind: TimelineKind, text: string) => set((s) => ({ timeline: [...s.timeline, { id: uid(), at: nowIso(), kind, text }] }));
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

        sendShare: async (what, opts) => {
          const s = get();
          if (s.share.status === "sending") return false; // one submission at a time
          if (s.connection.status !== "connected") {
            set({ share: { ...s.share, status: "failed", error: s.connection.status === "expired" ? "The Claude connection expired. Reconnect, then share again. Your answers are saved." : "Connect Claude first." } });
            return false;
          }
          // The advisor authorizes this copy. It is validated, keyed, sent and confirmed exactly as it stands now; anything
          // edited while it is in flight stays an unshared change.
          const authorized: ProtoWorkspace = structuredClone(s.ws);
          const discrepancy = s.discrepancy;
          // The brief is checked on what would be sent: an invalid brief is never sent.
          const required = shareChecks(authorized, { discrepancyOpen: discrepancy === "open" }).filter((c) => c.level === "required");
          if (required.length) {
            log("blocked", `Not sent: ${required.length} item${required.length === 1 ? "" : "s"} to resolve first`);
            return false;
          }
          const hash = shareHash({ ws: authorized, discrepancy });
          // Answering Claude's open question counts even when the answer was already recorded: confirming it is the answer.
          const answering = opts?.answering && s.claude.question?.id === opts.answering ? opts.answering : null;
          const confirms = answering != null && !s.share.answered.includes(answering);
          if (s.share.status === "saved" && s.share.hash === hash && !confirms) return false; // nothing new: an accidental repeat
          // Idempotency key: the revision this update builds on, its content and the question it answers. A retry of the
          // same update carries the same key, so the server saves it once however many times it is sent.
          const key = `${s.share.revision}:${hash}${answering ? `:${answering}` : ""}`;
          set({ share: { ...s.share, status: "sending", error: null, pendingKey: key } });
          log("submitted", `Update ${s.share.revision + 1} sent${what ? `: ${what}` : ""}`);
          await wait(900, s.sim.slow);
          const after = get();
          if (after.sim.failNextShare) {
            set({ share: { ...after.share, status: "failed", error: "Stratovell couldn't be reached, so nothing was saved. Your answers are kept." }, sim: { ...after.sim, failNextShare: false } });
            log("failed", "Not saved: Stratovell couldn't be reached");
            return false;
          }
          const duplicate = after.server.key === key;
          const reviewedAt = nowIso();
          // Sharing records the advisor's review of the brief they authorized; the server keeps that copy.
          const sent: ProtoWorkspace = { ...authorized, client: recordReview(authorized.client, reviewedAt) };
          const server = duplicate ? after.server : { revision: after.server.revision + 1, key, ws: sent, answered: answering ? [...new Set([...after.server.answered, answering])] : after.server.answered };
          if (after.sim.dropAck) {
            set({ server, share: { ...after.share, status: "failed", error: "Stratovell didn't confirm it. Sharing again is safe: an update is never saved twice." }, sim: { ...after.sim, dropAck: false } });
            log("unconfirmed", "No confirmation received from Stratovell");
            return false;
          }
          // The advisor's copy keeps every edit made while sending. Only answers still as authorized count as reviewed;
          // a changed one stays unshared until the next update.
          const unchanged = QUESTIONS.map((q) => q.id).filter((q) => answerHash(after.ws.client, q) === answerHash(authorized.client, q));
          touch({ ws: { ...after.ws, client: recordReview(after.ws.client, reviewedAt, unchanged) }, server });
          set((x) => ({
            share: {
              revision: server.revision,
              status: "saved",
              sentAt: nowIso(),
              hash,
              snapshot: server.ws,
              answered: answering ? [...new Set([...x.share.answered, answering])] : x.share.answered,
              error: null,
              readRevision: x.share.readRevision,
              readAt: x.share.readAt,
              pendingKey: null,
            },
          }));
          log(duplicate ? "deduplicated" : "saved", duplicate ? `Update ${server.revision} confirmed; the retry wasn't saved twice` : `Update ${server.revision} saved by Stratovell`);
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
          // A decision Stratovell refused isn't resubmitted until the engagement changes (no repeated doomed submissions).
          if (s.claude.refused && s.claude.refused.revision === s.share.revision) {
            set({ claude: { ...s.claude, phase: "blocked" } });
            say("claude", `Nothing has changed since Stratovell refused my proposal for update ${s.share.revision}, so I haven't resubmitted it. Change the engagement in Stratovell and share an update.`, "error");
            return;
          }
          set({ share: { ...s.share, readRevision: s.share.revision, readAt: nowIso() } });
          say("tool", `Read update ${s.share.revision} from Stratovell`);
          log("read", `Claude read update ${s.share.revision}`);
          const now = new Date();
          // Claude reads the update Stratovell saved, never the advisor's unshared edits. A revision is decided without the
          // proposal it replaces, so the earlier trades aren't counted twice.
          const shared = s.proposal.strategy ? supersede(s.server.ws ?? s.ws, now) : (s.server.ws ?? s.ws);
          const decide = (d: SimDecision) => runDecision(shared, d, s.sim.limitMode, now);
          const retainReviewed = questionStatus(shared.client, "securitiesToRetain") === "reviewed";
          const pick = !retainReviewed
            ? { d: QUESTION_RETAIN, field: "securitiesToRetain" as const }
            : s.sim.askCurrency && !s.claude.asked.includes("liquidity")
              ? { d: QUESTION_WITHDRAWAL, field: "liquidity" as const }
              : s.sim.secondQuestion && !s.claude.asked.includes("costBasis")
                ? { d: QUESTION_COST_BASIS, field: "costBasis" as const }
                : null;
          if (pick) {
            const run = decide(pick.d);
            set({ claude: { phase: "question", question: { id: uid(), ...run.question!, field: pick.field, askedRevision: s.share.revision }, asked: [...s.claude.asked, pick.field], trace: run.trace, limitNote: null, refused: null } });
            say("claude", `${pick.d.question!.text} It decides ${pick.d.question!.decides.charAt(0).toLowerCase()}${pick.d.question!.decides.slice(1)} You can answer in Stratovell.`);
            log("question", `Claude asked a question about update ${s.share.revision}`);
            return;
          }
          const retained = answerValue(shared.client, "securitiesToRetain")?.securities ?? [];
          const amount = answerValue(shared.client, "liquidity")?.amount ?? 0;
          let used: SimDecision = retained.length > 0 ? PROPOSAL_KEEP : amount > CASH_COVERS ? PROPOSAL_CASH : PROPOSAL;
          let run = decide(used);
          let limitNote: string | null = null;
          // Only the trade-line limit is worth a smaller resubmission; any other refusal needs the advisor.
          if (!run.ok && s.sim.limitMode === "today" && /at most \d+ records/.test(run.error ?? "") && (used.groups?.length ?? 0) > 1) {
            say("tool", `Stratovell refused the first submission: ${run.error}`, "error");
            await wait(900, s.sim.slow);
            used = { ...used, groups: used.groups!.slice(0, 1) };
            run = decide(used);
            limitNote = "To fit today's 4-leg limit, Claude dropped the IRA group. The result stays further from its proposed mix.";
          }
          if (!run.ok) {
            set({ claude: { ...s.claude, phase: "blocked", refused: { revision: s.share.revision, error: run.error ?? "Refused" } } });
            say("claude", `Stratovell refused the proposal: ${run.error}`, "error");
            log("refused", `Stratovell refused Claude's decision for update ${s.share.revision}`);
            return;
          }
          const note = run.drafts[0].complianceNote;
          const defs: GroupDef[] = run.groups.map((g) => {
            const src = used.groups!.find((x) => x.title === g.title)!;
            return rebuildGroup(shared, { id: g.id, title: g.title, rationale: g.rationale, legs: src.legs }, note, now);
          });
          // A revised proposal replaces the current one: an earlier approval stays only in its approved version.
          const revised = !!s.proposal.strategy;
          const nextWs = revised ? supersede(s.ws, now) : s.ws;
          set({ ws: nextWs, claude: { phase: "proposal", question: null, asked: s.claude.asked, trace: run.trace, limitNote, refused: null }, proposal: { strategy: run.drafts[0], groups: defs, receivedAt: nowIso(), approvedAt: null, editedAt: null, fromRevision: s.share.revision, approvedBrief: null, weights: weightsText(used) }, excluded: [] });
          say("claude", `I ${revised ? "revised the proposal to" : "proposed"} a ${weightsText(used)} mix with ${defs.length} trade group${defs.length === 1 ? "" : "s"}. Review it in Stratovell; nothing is approved until you approve it there.`);
          log("decision", `Claude returned ${revised ? "a revised" : "a"} proposal from update ${s.share.revision}`);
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
          const next = approveProposal(s.ws, s.proposal.strategy, groups, new Date());
          touch({ ws: next, proposal: { ...s.proposal, approvedAt: nowIso(), approvedBrief: briefText(next) } });
          log("approved", "You approved the proposal");
          get().notify("Proposal approved");
        },
        reReview: (note) => {
          const s = get();
          if (!s.proposal.approvedAt || !note.trim()) return false;
          const next = reReviewStrategy(s.ws, note, new Date());
          touch({ ws: next, proposal: { ...s.proposal, approvedBrief: briefText(next) } });
          log("reviewed", "You re-reviewed the proposal against the changed facts");
          get().notify("Re-review recorded");
          return true;
        },
        approveVersion: () => {
          const s = get();
          const key = deliveryKey(s.ws);
          const latest = s.versions[s.versions.length - 1];
          // Only an approved proposal with every delivery check passing, and only once per set of facts.
          if (!s.proposal.approvedAt || !readinessOf(s.ws, new Date()).ready || latest?.key === key) return false;
          const strategy = s.ws.recommendations.find((r) => r.allocationStrategy && r.approvedByAdvisor);
          const liq = answerValue(s.ws.client, "liquidity");
          const n = s.versions.length + 1;
          const v: Version = {
            n,
            approvedAt: nowIso(),
            generatedAt: null,
            key,
            title: strategy?.title ?? "Proposal",
            withdrawal: liq?.need === "planned" && liq.amount != null ? `${liq.amount.toLocaleString("en-US")} ${liq.currency ?? ""}`.trim() : "None planned",
            mix: s.proposal.weights ?? "",
            trades: s.ws.recommendations.filter((r) => r.relatedHoldingId && r.approvedByAdvisor).length,
            snapshot: s.ws,
            sharing: {
              updates: s.share.revision,
              decidedFrom: s.proposal.fromRevision ?? null,
              readRevision: s.share.readRevision,
              events: s.timeline.filter((e) => SHARING_KINDS.includes(e.kind)).map((e) => ({ ...e })),
            },
          };
          touch({ versions: [...s.versions, v], delivery: { status: "none", error: null } });
          log("version", `Version ${n} approved`);
          return true;
        },
        generate: async () => {
          const s = get();
          const latest = s.versions[s.versions.length - 1];
          if (!latest || latest.key !== deliveryKey(s.ws) || s.delivery.status === "generating") return;
          touch({ delivery: { status: "generating", error: null } });
          await wait(2200, s.sim.slow);
          const after = get();
          if (after.sim.failNextGeneration) {
            set({ delivery: { status: "failed", error: `The document service timed out. Version ${latest.n} is unchanged.` }, sim: { ...after.sim, failNextGeneration: false } });
            return;
          }
          const at = nowIso();
          touch({ delivery: { status: "done", error: null }, versions: after.versions.map((v) => (v.n === latest.n ? { ...v, generatedAt: at } : v)) });
          log("generated", `Version ${latest.n}: client proposal and advisor record generated`);
          get().notify("Client proposal and advisor record are ready");
        },
        reprint: (n) => {
          log("reprinted", `Version ${n} reprinted exactly as approved`);
          get().notify(`Version ${n} reprinted as approved`, "info");
        },
        stopSharing: () => {
          touch({ connection: { status: "stopped", at: null }, stoppedAt: nowIso(), share: { ...get().share, status: "none" } });
          log("stopped", "Sharing stopped");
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
          set({ sim: { ...keep, slow: false, failNextShare: false, dropAck: false, askCurrency: false, failNextExtraction: false, failNextGeneration: false, expireConnection: false, secondQuestion: false } });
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
          if (step >= 13) await g().sendShare("your answer to Claude's question", { answering: g().claude.question?.id });
          if (step >= 14) await g().askClaude();
          if (step >= 16) g().approve();
          if (step >= 17) g().approveVersion();
          if (step >= 18) await g().generate();
          set({ toast: null, sim: keep });
        },
      };
    },
    {
      name: PROTO_KEY,
      storage: createJSONStorage(() => localStorage),
      version: PROTO_VERSION,
      // Earlier prototype state has no versions or timeline: start the journey again rather than guess.
      migrate: (persisted, from) => (from < PROTO_VERSION ? ({ ...fresh(), sim: DEFAULT_SIM, panelHidden: false, excluded: [] } as unknown as Proto) : (persisted as Proto)),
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
        if (s.delivery.status === "generating") s.delivery = { status: "failed", error: "The page closed before the documents were ready. The approved version is unchanged." };
        if (s.connection.status === "connecting") s.connection = { status: "not_connected", at: null };
        if (s.claude.phase === "reading") s.claude = { ...s.claude, phase: "idle" };
      },
    }
  )
);

/** Whether Claude's question is still open, or the advisor's answer has been shared (finding 1). */
/**
 * Claude's question as the advisor sees it: open until an update after it is saved; then "answer_shared" only while
 * the engagement is still what Claude received, and "answer_changed" once the advisor edits it again without sharing.
 */
export function questionState(s: ProtoState): "open" | "answer_shared" | "answer_changed" | null {
  const q = s.claude.question;
  if (s.claude.phase !== "question" || !q) return null;
  if (s.share.revision <= q.askedRevision) return "open";
  return s.share.status === "saved" && !shareChanged(s) ? "answer_shared" : "answer_changed";
}

export const latestVersion = (s: ProtoState): Version | null => s.versions[s.versions.length - 1] ?? null;
/** The latest approved version still describes the workspace: nothing it froze has changed. */
export const versionCurrent = (s: ProtoState) => latestVersion(s)?.key === deliveryKey(s.ws);
/** The approved proposal's facts changed since it was decided or last re-reviewed (the shared readiness check). */
export const proposalStale = (s: ProtoState) => !!s.proposal.approvedAt && staleChanges(s.ws, new Date()) != null;

/** The one status phrase for the proposal, used everywhere (finding E). */
export function proposalStatus(s: ProtoState): string {
  const current = versionCurrent(s);
  const v = latestVersion(s);
  if (v && current && v.generatedAt) return "Delivered";
  if (v && current) return "Ready to deliver";
  if (s.proposal.approvedAt) return proposalStale(s) ? "Changed since approval" : "Approved";
  if (s.proposal.strategy && s.proposal.editedAt) return "Awaiting advisor approval";
  if (s.proposal.strategy) return "Draft ready for review";
  if (questionState(s) === "open") return "Additional information required";
  if (s.share.revision > 0) return "Awaiting Claude";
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
