// Final polish P2: read the share list again when the advisor comes back from Claude: the window regains focus, the
// page is restored from the back-forward cache, or the tab becomes visible (a phone switching back from the Claude
// app fires this, often without focus). Only the browser's own events: no timer, no polling. One return fires several
// of these together, so reads closer than MIN_GAP_MS apart count as one.

export const MIN_GAP_MS = 1_500;

export function onReturn(p: {
  win: Pick<EventTarget, "addEventListener" | "removeEventListener">;
  doc: Pick<EventTarget, "addEventListener" | "removeEventListener"> & { visibilityState: DocumentVisibilityState };
  refresh: () => void;
  now?: () => number;
}): () => void {
  const now = p.now ?? (() => Date.now());
  let last = -Infinity;
  const read = () => {
    const t = now();
    if (t - last < MIN_GAP_MS) return;
    last = t;
    p.refresh();
  };
  const visible = () => {
    if (p.doc.visibilityState === "visible") read();
  };
  p.win.addEventListener("focus", read);
  p.win.addEventListener("pageshow", read);
  p.doc.addEventListener("visibilitychange", visible);
  return () => {
    p.win.removeEventListener("focus", read);
    p.win.removeEventListener("pageshow", read);
    p.doc.removeEventListener("visibilitychange", visible);
  };
}
