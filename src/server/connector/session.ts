import { ALLOCATION_TASK_VERSION, PROMPT_VERSION, TOOLS_VERSION, type CopilotResult } from "@/copilot/agent";
import type { AgentContext } from "@/copilot/context";
import { checkFigures } from "@/copilot/evidence";
import type { CopilotSnapshot } from "@/copilot/snapshot";
import { TEST_PROVIDER_MODEL } from "@/copilot/testProvider";
import { CopilotContext, copilotToolsFor, executeTool } from "@/copilot/tools";
import { USE_IN_CLAUDE_MARK, USE_IN_CLAUDE_MODEL, runOrigin } from "@/engines/recommendationOrigin";
import type { WorkingDraft } from "@/domain/types";

// #123: one Claude conversation's tool calls through "Use in Claude". Each MCP request is separate, so every call
// rebuilds the allocation task's tool context from the grant's minimum inputs and replays the grant's earlier calls,
// each on its own turn. The result is the web path's: the same tools, engines and checks (decision inputs read first,
// one decision, funded groups from holdings already owned, an oversale refused), and identity redaction on everything
// returned to Claude.

/** The allocation task's prompt version, marked as returned through the connector. */
export const CONNECTOR_PROMPT_VERSION = `${PROMPT_VERSION}+${ALLOCATION_TASK_VERSION}${USE_IN_CLAUDE_MARK}2026-12-01`;
/** As many tool calls as one agent run may make. */
export const MAX_CONNECTOR_CALLS = 30;
export const CONNECTOR_TOOLS = copilotToolsFor("allocation_proposal");
const TOOL_NAMES = new Set(CONNECTOR_TOOLS.map((t) => t.name));

export interface RecordedCall {
  name: string;
  arguments: unknown;
}
export type Inputs = CopilotSnapshot & { workingDraft: WorkingDraft };

/** The tool context after the grant's earlier calls, ready for the next one. */
export function replay(inputs: Inputs, calls: RecordedCall[], now: Date): CopilotContext {
  const ctx = new CopilotContext(inputs, now);
  ctx.task = "allocation_proposal";
  calls.forEach((c, i) => {
    ctx.turn = i;
    executeTool(ctx, c.name, c.arguments);
  });
  ctx.turn = calls.length;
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
}

export function callTool(inputs: Inputs, calls: RecordedCall[], name: string, args: unknown, now: Date): CallOutcome {
  const ctx = replay(inputs, calls, now);
  if (calls.length >= MAX_CONNECTOR_CALLS) return { text: `This share has reached its limit of ${MAX_CONNECTOR_CALLS} tool calls. Ask the advisor to share the engagement again from Stratovell.`, isError: true, record: false, decided: false, ctx };
  const had = !!ctx.allocation;
  const r = executeTool(ctx, name, args);
  return { text: ctx.redact(r.content, !r.isError), isError: r.isError, record: TOOL_NAMES.has(name) || !!r.forbidden, decided: !had && !!ctx.allocation, ctx };
}

/**
 * The draft as Stratovell shows it for review: the web path's result shape, bound to the engagement as the advisor
 * shared it (its full-workspace context), labelled Claude's only when the code went to Claude's own callback.
 */
export function connectorResult(ctx: CopilotContext, o: { claude: boolean; engagement: AgentContext }): CopilotResult {
  const a = ctx.allocation;
  const addable = !!a && a.outcome !== "ask";
  const origin = o.claude ? runOrigin({ provider: "anthropic", models: [USE_IN_CLAUDE_MODEL], promptVersion: CONNECTOR_PROMPT_VERSION }) : runOrigin({ provider: "test" });
  const drafts = addable ? ctx.drafts : [];
  const answer = o.claude
    ? "Prepared in your Claude conversation through Use in Claude, from the inputs you shared. Review it here: nothing is added or approved until you choose."
    : "**Test example (not Claude).** Returned through the connector by a test client, not Claude, from the inputs you shared. Nothing is added or approved until you choose.";
  const cardTexts = a ? [a.headline, a.rationale, ...a.clientBasis.map((b) => b.supports), a.alternative?.summary ?? "", ...a.groups.flatMap((g) => [g.title, g.rationale]), a.question?.text ?? "", a.question?.decides ?? ""] : [];
  return {
    mode: o.claude ? "live" : "test",
    status: "completed",
    answer,
    drafts: drafts.map((d) => ({ ...d, origin })),
    trace: [],
    evidence: ctx.evidence.map(({ id, tool, summary }) => ({ id, tool, summary })),
    figures: checkFigures([...drafts.map((d) => d.rationale), ...cardTexts].map((t) => ctx.withoutUntrusted(t)), ctx.evidence.map((e) => e.numbers)),
    context: o.engagement,
    forbiddenAttempts: ctx.forbiddenAttempts,
    task: "allocation_proposal",
    ...(a ? { allocation: { ...a, addable } } : {}),
    provider: {
      name: o.claude ? "anthropic" : "test",
      requestedModel: o.claude ? "your Claude chat, via Use in Claude" : TEST_PROVIDER_MODEL,
      actualModels: o.claude ? [USE_IN_CLAUDE_MODEL] : [],
      fallbackUsed: false,
      promptVersion: CONNECTOR_PROMPT_VERSION,
      toolsVersion: TOOLS_VERSION,
    },
    usage: { requests: 0, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 },
  };
}
