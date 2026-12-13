import { describe, expect, it, vi } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { STOP_SHARING_CONSEQUENCES, StopSharingDialog, confirmStop, stoppedLine } from "@/components/connector/StopSharingDialog";

// Task 8: every Stop sharing control asks once, saying what stopping does, then uses the existing server revocation.

const dialog = (open: boolean, extra: Partial<React.ComponentProps<typeof StopSharingDialog>> = {}) =>
  renderToStaticMarkup(React.createElement(StopSharingDialog, { open, busy: false, error: null, onCancel: () => {}, onConfirm: () => {}, ...extra }));

describe("StopSharingDialog", () => {
  it("lists the four consequences, in order, with Keep sharing and Stop sharing", () => {
    expect(STOP_SHARING_CONSEQUENCES).toEqual([
      "Claude loses access to this engagement right away.",
      "The Claude conversation has to sign in to Stratovell again before it can reconnect.",
      "Recommendations you added and versions you approved stay in Stratovell.",
      "An update still waiting to be shared can't restore it.",
    ]);
    const html = dialog(true);
    expect(html).toMatch(/role="dialog"/);
    expect(html).toMatch(/aria-modal="true"/);
    expect(html).toContain("Stop sharing with Claude?");
    let at = 0;
    for (const line of STOP_SHARING_CONSEQUENCES) {
      const i = html.indexOf(line.replace("'", "&#x27;"));
      expect(i).toBeGreaterThan(at);
      at = i;
    }
    expect(html).toContain(">Keep sharing<");
    expect(html).toContain(">Stop sharing<");
  });

  it("renders nothing while closed", () => {
    expect(dialog(false)).toBe("");
  });

  it("shows a failure inside the dialog", () => {
    expect(dialog(true, { error: "Stratovell couldn't stop sharing. Claude can still read this engagement; try again." })).toMatch(/role="alert"[^>]*>Stratovell couldn&#x27;t stop sharing\. Claude can still read this engagement; try again\./);
  });
});

describe("confirmStop", () => {
  const at = new Date("2026-12-13T16:05:00.000Z");

  it("stops the share once through the existing revocation and reports the time", async () => {
    const stop = vi.fn(async () => true);
    await expect(confirmStop("grant_1", { stop, list: async () => [], ended: () => {}, now: () => at })).resolves.toEqual({ ok: true, at });
    expect(stop).toHaveBeenCalledTimes(1);
    expect(stop).toHaveBeenCalledWith("grant_1");
  });

  // Review of #151: "nothing changed" only once the server still lists the share (redesignCorrections.test.ts covers the rest).
  it("a failed stop whose share is still listed reports nothing stopped and that Claude can still read it", async () => {
    const listed = async () => [{ id: "grant_1" }];
    const error = "Stratovell couldn't stop sharing. Claude can still read this engagement; try again.";
    await expect(confirmStop("grant_1", { stop: async () => false, list: listed, ended: () => {}, now: () => at })).resolves.toEqual({ ok: false, unknown: false, error });
    await expect(confirmStop("grant_1", { stop: async () => Promise.reject(new Error("offline")), list: listed, ended: () => {}, now: () => at })).resolves.toEqual({ ok: false, unknown: false, error });
  });

  it("stopping leaves recommendations, approved versions and the PDF history as they are", async () => {
    const { useAtlasStore } = await import("@/store/useStore");
    const before = useAtlasStore.getState();
    const kept = { recommendations: before.recommendations, snapshots: before.snapshots, pdfHistory: before.pdfHistory, workingDraft: before.workingDraft };
    await confirmStop("grant_1", { stop: async () => true, list: async () => [], ended: () => {}, now: () => at });
    const after = useAtlasStore.getState();
    expect({ recommendations: after.recommendations, snapshots: after.snapshots, pdfHistory: after.pdfHistory, workingDraft: after.workingDraft }).toEqual(kept);
  });

  it("says when sharing stopped and what stays", () => {
    expect(stoppedLine(at, (d) => d.toISOString())).toBe("Sharing stopped at 2026-12-13T16:05:00.000Z. Claude can't read this engagement. Your recommendations and approved versions are unchanged.");
  });
});
