import { describe, expect, it } from "vitest";

// Final usability task 2 (docs/roadmap/FINAL_USABILITY.md): Claude follows the advisor's recorded targets. The owner's
// step 3 text appears word for word in the allocation task (web and hosted runs), the Use in Claude connector's
// instructions and the propose_allocation description; none still calls Claude's weights separate from the targets.

const STEP_3 =
  "If the scope overview shows the advisor's target mix, use it as proposed_weights unless the reviewed brief contradicts it; if you depart from it, say which answer requires that in client_basis. With no recorded target, the weights are your judgment. The engines calculate what the actions achieve and any gap. Never invent a security, price, fee or tax result.";

async function texts() {
  const { ALLOCATION_TASK_TEXT } = await import("@/copilot/agent");
  const { CONNECTOR_INSTRUCTIONS } = await import("@/server/connector/connector");
  const { copilotToolsFor } = await import("@/copilot/tools");
  const propose = copilotToolsFor("allocation_proposal").find((t) => t.name === "propose_allocation");
  if (!propose) throw new Error("propose_allocation is not offered for the allocation task");
  return { task: ALLOCATION_TASK_TEXT, connector: CONNECTOR_INSTRUCTIONS, tool: propose.description ?? "" };
}

describe("Claude is told to follow the advisor's recorded targets", () => {
  it("the allocation task and the connector instructions carry step 3 word for word", async () => {
    const t = await texts();
    expect(t.task).toContain(`3. ${STEP_3}`);
    expect(t.connector).toContain(`3. ${STEP_3}`);
  });

  it("the propose_allocation description carries the same text", async () => {
    const t = await texts();
    expect(t.tool).toContain(STEP_3);
  });

  it("all three say to use the target mix as proposed_weights, and none calls the weights separate from the advisor's targets", async () => {
    for (const [where, text] of Object.entries(await texts())) {
      expect(text, where).toContain("use it as proposed_weights");
      expect(text, where).toContain("client_basis");
      expect(text, where).not.toContain("separate from the advisor");
    }
  });

  it("the task and tool versions move with the text", async () => {
    const { ALLOCATION_TASK_VERSION, TOOLS_VERSION } = await import("@/copilot/agent");
    expect(ALLOCATION_TASK_VERSION).toBe("allocation-task-2026-12-16");
    expect(TOOLS_VERSION).toBe("claude-led-2026-12-16-targets");
  });
});
