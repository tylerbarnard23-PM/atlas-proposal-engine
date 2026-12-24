import { describe, expect, it } from "vitest";
import * as React from "react";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { CONNECTOR_ADDRESSES, otherConnectorEntry } from "@/components/connector/connectorAddresses";
import { DuplicateEntries } from "@/components/connector/DuplicateEntries";
import { PRODUCTION_ORIGIN } from "@/domain/publicSite";

// UI polish PR 6, 8p (docs/roadmap/UI_POLISH_PR6_SHARING.md): during the migration Claude.ai can list two Stratovell
// entries, the original connector and plugin 0.1.2's. Stratovell AI and the install notes say which to keep (the one
// at the address where the work is saved) and how to remove the other. Text only: no address, token or share changes.

const UPLOAD = "integrations/claude-plugin/upload";
const zipUrl = (v: string) => JSON.parse(execFileSync("unzip", ["-p", `${UPLOAD}/stratovell-plugin-${v}.zip`, ".mcp.json"]).toString()).mcpServers.stratovell.url as string;
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&#x27;|&apos;/g, "'").replace(/&quot;|[“”]/g, '"').replace(/\s+/g, " ").trim();

describe("8p: the two connector addresses", () => {
  it("are the addresses the delivered plugin zips use", () => {
    expect(CONNECTOR_ADDRESSES.legacy).toBe(`${PRODUCTION_ORIGIN}/api/mcp`);
    expect(CONNECTOR_ADDRESSES.legacy).toBe(zipUrl("0.1.1"));
    expect(CONNECTOR_ADDRESSES.primary).toBe(zipUrl("0.1.2"));
    expect(CONNECTOR_ADDRESSES.primary).toBe(JSON.parse(readFileSync("integrations/claude-plugin/stratovell/.mcp.json", "utf8")).mcpServers.stratovell.url);
  });

  it("the other entry is the other production address, and there is none elsewhere", () => {
    expect(otherConnectorEntry(CONNECTOR_ADDRESSES.primary)).toBe(CONNECTOR_ADDRESSES.legacy);
    expect(otherConnectorEntry(CONNECTOR_ADDRESSES.legacy)).toBe(CONNECTOR_ADDRESSES.primary);
    for (const a of ["https://stratovell-rehearsal.vercel.app/api/mcp", "http://pr6.localhost:3996/api/mcp", "", "https://stratovell.vercel.app/api/mcp/extra"]) expect(otherConnectorEntry(a), a).toBeNull();
  });
});

describe("8p: Stratovell AI explains the two entries", () => {
  it.each([
    ["the Stratovell address", CONNECTOR_ADDRESSES.primary, CONNECTOR_ADDRESSES.legacy],
    ["the original address", CONNECTOR_ADDRESSES.legacy, CONNECTOR_ADDRESSES.primary],
  ])("on %s: keep this page's entry, remove the other", (_, here, other) => {
    const html = renderToStaticMarkup(React.createElement(DuplicateEntries, { address: here }));
    const t = text(html);
    expect(html).toContain('data-testid="use-in-claude-duplicates"');
    expect(t).toMatch(/two Stratovell entries/);
    expect(t).toContain(here);
    expect(t).toContain(other);
    expect(t).toMatch(new RegExp(`Keep the one at ${here.replace(/[.\/]/g, "\\$&")}`));
    expect(t).toMatch(/Customize › Connectors/);
    expect(t).toMatch(/Customize › Plugins/);
    expect(t).toMatch(/until they expire or you stop them/);
    expect(html).toContain('href="https://claude.ai/customize/connectors"');
    expect(html).toContain('href="https://claude.ai/customize/plugins"');
  });

  it("shows nothing on any other address", () => {
    expect(renderToStaticMarkup(React.createElement(DuplicateEntries, { address: "https://stratovell-rehearsal.vercel.app/api/mcp" }))).toBe("");
    expect(renderToStaticMarkup(React.createElement(DuplicateEntries, { address: "" }))).toBe("");
  });

  it("sits under the connection steps, given the page's own connector address", () => {
    const panel = readFileSync("src/components/connector/ClaudeConnection.tsx", "utf8");
    const steps = panel.slice(panel.indexOf('data-testid="use-in-claude-steps"'), panel.indexOf("</details>", panel.indexOf('data-testid="use-in-claude-steps"')));
    expect(steps).toContain("<DuplicateEntries address={address} />");
  });
});

describe("8p: the install notes", () => {
  const notes = readFileSync("integrations/claude-plugin/INSTALL_NOTES.md", "utf8");

  it("name both addresses and say which entry to keep and how to remove the other", () => {
    expect(notes).toContain(CONNECTOR_ADDRESSES.legacy);
    expect(notes).toContain(CONNECTOR_ADDRESSES.primary);
    expect(notes).toMatch(/0\.1\.1/);
    expect(notes).toMatch(/0\.1\.2/);
    expect(notes).toMatch(/Keep the entry/);
    expect(notes).toMatch(/claude\.ai\/customize\/connectors/);
    expect(notes).toMatch(/claude\.ai\/customize\/plugins/);
  });

  it("sit outside the plugin package, which is unchanged, and the PoC note links them", () => {
    const listed = execFileSync("unzip", ["-Z1", `${UPLOAD}/stratovell-plugin-0.1.2.zip`]).toString().split("\n").filter(Boolean);
    expect(listed).not.toContain("INSTALL_NOTES.md");
    expect(execFileSync("unzip", ["-p", `${UPLOAD}/stratovell-plugin-0.1.2.zip`, "README.md"]).toString()).toBe(readFileSync("integrations/claude-plugin/stratovell/README.md", "utf8"));
    expect(readFileSync("docs/roadmap/CLAUDE_PLUGIN_POC.md", "utf8")).toContain("../../integrations/claude-plugin/INSTALL_NOTES.md");
  });
});
