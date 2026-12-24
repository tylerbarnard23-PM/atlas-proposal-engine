"use client";

import * as React from "react";
import { DOCUMENT_WIDTH_PX, fitScale } from "@/app/meeting/[id]/meetingFit";

// UI polish PR 7 (recorded by PR 3): Deliver › PDF embeds the document at its printed width (8.5in, 816px). On a frame
// narrower than that, a phone, the right part of each page was cut off. The frame now measures its width and scales the
// document to it with the meeting view's own fit scale, never above actual size; the frame keeps its height and shows
// proportionally more of the document. Screen only: the template, the issued PDF and print are unchanged.

/** The document's printed width in CSS pixels. */
export const PREVIEW_DOCUMENT_WIDTH_PX = DOCUMENT_WIDTH_PX;
/** The frame's height on screen, as before. */
export const PREVIEW_FRAME_HEIGHT_PX = 820;

/** How the document sits in a frame `available` CSS pixels wide: at actual size, or scaled down to fit. */
export function previewFrameLayout(available: number): { scale: number; width: number | null; height: number } {
  const scale = fitScale(available);
  if (scale === 1) return { scale: 1, width: null, height: PREVIEW_FRAME_HEIGHT_PX };
  return { scale, width: PREVIEW_DOCUMENT_WIDTH_PX, height: Math.round(PREVIEW_FRAME_HEIGHT_PX / scale) };
}

export function PdfPreviewFrame({ src }: { src: string }) {
  const region = React.useRef<HTMLDivElement>(null);
  const [available, setAvailable] = React.useState(0);
  React.useEffect(() => {
    const el = region.current;
    if (!el) return;
    const update = () => setAvailable(el.clientWidth);
    update();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(update) : null;
    ro?.observe(el);
    window.addEventListener("resize", update);
    return () => {
      ro?.disconnect();
      window.removeEventListener("resize", update);
    };
  }, []);
  const layout = previewFrameLayout(available);
  return (
    <div ref={region} className="overflow-hidden border-t border-ink-100 bg-white" style={{ height: `${PREVIEW_FRAME_HEIGHT_PX}px` }} data-testid="pdf-preview-frame" data-scale={layout.scale}>
      <iframe
        src={src}
        title="PDF Preview"
        className="block w-full bg-white"
        style={
          layout.width === null
            ? { height: `${layout.height}px` }
            : { width: `${layout.width}px`, height: `${layout.height}px`, transform: `scale(${layout.scale})`, transformOrigin: "top left" }
        }
      />
    </div>
  );
}
