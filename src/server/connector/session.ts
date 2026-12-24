import { ALLOCATION_TASK_VERSION, PROMPT_VERSION, TOOLS_VERSION, type CopilotResult } from "@/copilot/agent";
import type { AgentContext } from "@/copilot/context";
import { checkFigures, draftClaimTexts, tradeEvidence, withHeldSentences } from "@/copilot/evidence";
import type { CopilotSnapshot } from "@/copilot/snapshot";
import { TEST_PROVIDER_MODEL } from "@/copilot/testProvider";
import { citationTexts, CopilotContext, copilotToolsFor, executeTool } from "@/copilot/tools";
import { candidateKey, type CandidateResolution } from "@/securityData/candidates";
import { USE_IN_CLAUDE_MARK } from "@/engines/recommendationOrigin";
import type { RecommendationOrigin } from "@/domain/types";
import type { WorkingDraft } from "@/domain/types";

// #123: one Claude conversation's tool calls through "Use in Claude". Each MCP request is separate, so every call
// rebuilds the allocation task's tool context from the grant's minimum inputs and replays the grant's earlier calls,
// each on its own turn. The result is the web path's: the same tools, engines and checks (decision inputs read first,
// one decision, funded groups from holdings already owned, an oversale refused), and identity redaction on everything
// returned to Claude.

/** The allocation task's prompt version, marked as returned through the connector. */
export const CONNECTOR_PROMPT_VERSION = `${PROMPT_VERSION}+${ALLOCATION_TASK_VERSION}${USE_IN_CLAUDE_MARK}2026-12-12`;
/** As many tool calls as one agent run may make. */
export const MAX_CONNECTOR_CALLS = 30;
export const CONNECTOR_TOOLS = copilotToolsFor("allocation_proposal");
const TOOL_NAMES = new Set(CONNECTOR_TOOLS.map((t) => t.name));

export interface RecordedCall {
  name: string;
  arguments: unknown;
  /** Redesign Task 4: the share revision the call was made at. Absent on calls recorded before revisions existed. */
  revision?: number;
  /** PR 5c (R3): 2 on every call recorded since citations by ref; absent on earlier calls, which replay on their own rules. */
  v?: 2;
  /**
   * PR 6c-1: what Stratovell's resolver returned for a resolve_security call, recorded with it so a replay uses the same
   * answer and never looks it up again. Only identifiers, SEC's issuer name and SIC: nothing about the client.
   */
  resolution?: CandidateResolution;
}
export type Inputs = CopilotSnapshot & { workingDraft: WorkingDraft };

/** The tool context after the grant's earlier calls, ready for the next one. */
export function replay(inputs: Inputs, calls: RecordedCall[], now: Date): CopilotContext {
  const ctx = new CopilotContext(inputs, now);
  ctx.task = "allocation_proposal";
  calls.forEach((c, i) => {
    ctx.turn = i;
    ctx.citationRules = c.v === 2 ? 2 : 1;
    if (c.resolution) ctx.resolutions.set(candidateKey(c.resolution.identifier), c.resolution);
    executeTool(ctx, c.name, c.arguments);
  });
  ctx.turn = calls.length;
  // The call about to run is new: the current rules.
  ctx.citationRules = 2;
  return ctx;
}

export interface CallOutcome {
  /** What Claude receives: the tool's result with identity removed. */
  text: string;
  isError: boolean;
  /** The call to record (unknown tools aren't recorded: they change nothing). */
  record: boolean;
  /** This call returned the grant's allocation decision. */
  decided: boolean;
  ctx: CopilotContext;
  /** PR 6c-1: the resolution this call used for the first time, to record with it. */
  resolution?: CandidateResolution;
}

export function callTool(inputs: Inputs, calls: RecordedCall[], name: string, args: unknown, now: Date, opts: { matchedRetry?: boolean; resolution?: CandidateResolution | null } = {}): CallOutcome {
  const ctx = replay(inputs, calls, now);
  // PR 6c-1: a resolution made for this call (before the share was locked) is used only if none was recorded since.
  // A recorded "couldn't be checked" may be replaced by a newer answer; any other recorded answer stands.
  const recorded = opts.resolution ? ctx.resolutions.get(candidateKey(opts.resolution.identifier)) : undefined;
  const fresh = opts.resolution && (!recorded || recorded.status === "unavailable") ? opts.resolution : undefined;
  if (fresh) ctx.resolutions.set(candidateKey(fresh.identifier), fresh);
  // PR 6a (Codex review of 886443e): an identical retry of a recorded decision makes no new call, so the call limit
  // doesn't apply to it; it returns the first result and records nothing.
  if (calls.length >= MAX_CONNECTOR_CALLS && !opts.matchedRetry) return { text: `This share has reached its limit of ${MAX_CONNECTOR_CALLS} tool calls. Ask the advisor to share the engagement again from Stratovell.`, isError: true, record: false, decided: false, ctx };
  const had = !!ctx.allocation;
  const r = executeTool(ctx, name, args);
  return { text: ctx.redact(r.content, !r.isError), isError: r.isError, record: TOOL_NAMES.has(name) || !!r.forbidden, decided: !had && !!ctx.allocation, ctx, ...(fresh ? { resolution: fresh } : {}) };
}

/**
 * The draft as Stratovell shows it for review: the web path's result shape, bound to the engagement as the advisor
 * shared it (its full-workspace context). Labelled from what Stratovell can verify (Codex review of #125, finding 5):
 * returned to a client registered with Claude's own connector callback ("connector", model unverified), or to a test
 * client that isn't Claude ("test_client"). A callback address doesn't establish authorship, so it is never "claude".
 */
export function connectorResult(ctx: CopilotContext, o: { claude: boolean; engagement: AgentContext }): CopilotResult {
  const a = ctx.allocation;
  const addable = !!a && a.outcome !== "ask";
  const origin: RecommendationOrigin = o.claude ? { kind: "connector", promptVersion: CONNECTOR_PROMPT_VERSION } : { kind: "example", source: "test_client" };
  const drafts = addable ? ctx.drafts : [];
  const answer = o.claude
    ? "**Returned via connector · model unverified.** Returned through Use in Claude from a conversation connected with Claude's own connector, using the inputs you shared. Stratovell can't verify which model wrote it. Nothing is added or approved until you choose."
    : "**Test client example (not Claude).** Returned through the connector by a scripted test client, not Claude, from the inputs you shared. No model wrote it. Nothing is added or approved until you choose.";
  const cardTexts = a ? [a.headline, a.rationale, ...a.clientBasis.map((b) => b.supports), a.alternative?.summary ?? "", ...a.groups.flatMap((g) => [g.title, g.rationale]), a.question?.text ?? "", a.question?.decides ?? "", ...citationTexts(a.citations)] : [];
  // UI polish PR 4: the decision's own trades support the figures that restate them (O2); a sentence still holding an
  // unmatched figure is stamped on its draft, so the client document leaves it out until the advisor edits it (8g).
  const figures = checkFigures([...draftClaimTexts(drafts), ...cardTexts].map((t) => ctx.withoutUntrusted(t)), [...ctx.evidence.map((e) => e.numbers), tradeEvidence(drafts, ctx.fxContext)]);
  return {
    mode: o.claude ? "live" : "test",
    status: "completed",
    answer,
    drafts: withHeldSentences(drafts.map((d) => ({ ...d, origin })), figures.unsupported, (t) => ctx.withoutUntrusted(t)),
    trace: [],
    evidence: ctx.evidence.map(({ id, tool, summary }) => ({ id, tool, summary })),
    figures,
    context: o.engagement,
    forbiddenAttempts: ctx.forbiddenAttempts,
    task: "allocation_proposal",
    ...(a ? { allocation: { ...a, addable } } : {}),
    provider: {
      name: o.claude ? "connector" : "test_client",
      requestedModel: o.claude ? "not reported (Use in Claude)" : "connector test client",
      actualModels: [],
      fallbackUsed: false,
      promptVersion: CONNECTOR_PROMPT_VERSION,
      toolsVersion: TOOLS_VERSION,
    },
    usage: { requests: 0, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 },
  };
}
