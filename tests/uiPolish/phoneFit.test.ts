import * as React from "react";
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

// UI polish PR 7 (docs/roadmap/UI_POLISH_PR7_RESPONSIVE_RESTORE.md, D): two phone defects recorded by earlier PRs.
// Deliver › PDF embedded the 8.5-inch document (816px) in a frame as wide as the card, so a phone cut off its right
// side (PR 3); it is now scaled to the frame's width with the meeting view's own fit scale, never above actual size.
// The questionnaire's view switch ran past the card on a 390px phone (PR 5); below sm it is now full width with
// wrapping labels. Vitest has no browser, so these pin the scale and the classes; the measured result is in the
// browser check. Fictional data only.

const classOf = (html: string, attr: string) => html.match(new RegExp(`<[^>]*${attr}[^>]*>`))?.[0].match(/class="([^"]*)"/)?.[1].split(/\s+/) ?? [];
const styleOf = (html: string, tag: string) => html.match(new RegExp(`<${tag}[^>]*style="([^"]*)"`))?.[1] ?? "";

describe("the PDF preview frame on a narrow screen", () => {
  it("scales the 816px document to the frame's width, never above actual size", async () => {
    const { PREVIEW_DOCUMENT_WIDTH_PX, previewFrameLayout } = await import("@/components/proposal/PdfPreviewFrame");
    expect(PREVIEW_DOCUMENT_WIDTH_PX).toBe(816);
    // 390px phone: the card body is the screen less the page padding.
    expect(previewFrameLayout(358)).toEqual({ scale: 0.438, width: 816, height: Math.round(820 / 0.438) });
    expect(previewFrameLayout(816)).toEqual({ scale: 1, width: null, height: 820 });
    expect(previewFrameLayout(1200)).toEqual({ scale: 1, width: null, height: 820 });
    // Not yet measured (server render, first paint): as today.
    expect(previewFrameLayout(0)).toEqual({ scale: 1, width: null, height: 820 });
  });

  it("renders the same template address, and at actual size until it has measured its frame", async () => {
    const { PdfPreviewFrame } = await import("@/components/proposal/PdfPreviewFrame");
    const html = renderToStaticMarkup(React.createElement(PdfPreviewFrame, { src: "/proposal-pdf/prop_fictional?embed=1" }));
    expect(html).toContain('src="/proposal-pdf/prop_fictional?embed=1"');
    expect(html).toContain('title="PDF Preview"');
    expect(html.match(/<iframe[^>]*class="([^"]*)"/)?.[1].split(/\s+/)).toEqual(expect.arrayContaining(["w-full", "bg-white"]));
    expect(styleOf(html, "iframe")).not.toContain("scale");
    expect(styleOf(html, "div")).toContain("height:820px");
  });
});

describe("the questionnaire's view switch on a phone", () => {
  it("is full width in two equal halves whose labels wrap below sm, and the inline switch from sm up", async () => {
    const { ModeSwitch } = await import("@/components/profile/DiscoveryOutstanding");
    const html = renderToStaticMarkup(React.createElement(ModeSwitch, { mode: "guided", onMode: () => undefined }));
    const group = classOf(html, 'role="group"');
    expect(group).toEqual(expect.arrayContaining(["grid", "w-full", "grid-cols-2", "sm:inline-flex", "sm:w-auto", "sm:shrink-0"]));
    expect(group).not.toContain("shrink-0");
    for (const m of ["guided", "full"]) {
      const button = classOf(html, `data-testid="mode-${m}"`);
      expect(button).toEqual(expect.arrayContaining(["min-h-11", "whitespace-normal", "sm:min-h-0", "sm:h-8"]));
      expect(button).not.toContain("h-8");
    }
    // The labels themselves are unchanged.
    expect(html).toContain(">Finish required questions<");
    expect(html).toContain(">View full questionnaire<");
  });
});
