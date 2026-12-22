import { describe, expect, it } from "vitest";
import { onReturn } from "@/components/connector/returnRefresh";

// Final polish P2: when the advisor comes back from Claude (another tab, another app on a phone, or the back button),
// the share list is read again once. No timer and no polling: only the browser's own return events.

function target() {
  const win = new EventTarget();
  const doc = Object.assign(new EventTarget(), { visibilityState: "visible" as DocumentVisibilityState });
  return { win, doc };
}

describe("refresh on return from Claude", () => {
  it("reads again on focus, on a page restored from the back-forward cache, and when the tab becomes visible", () => {
    const { win, doc } = target();
    let now = 0;
    let n = 0;
    onReturn({ win, doc, refresh: () => n++, now: () => now });
    win.dispatchEvent(new Event("focus"));
    now += 5_000;
    win.dispatchEvent(new Event("pageshow"));
    now += 5_000;
    doc.dispatchEvent(new Event("visibilitychange"));
    expect(n).toBe(3);
  });

  it("one return is one read, though the browser fires visibilitychange and focus together", () => {
    const { win, doc } = target();
    let n = 0;
    onReturn({ win, doc, refresh: () => n++, now: () => 1_000 });
    doc.dispatchEvent(new Event("visibilitychange"));
    win.dispatchEvent(new Event("focus"));
    expect(n).toBe(1);
  });

  it("going to the background reads nothing", () => {
    const { win, doc } = target();
    doc.visibilityState = "hidden";
    let n = 0;
    onReturn({ win, doc, refresh: () => n++, now: () => 1_000 });
    doc.dispatchEvent(new Event("visibilitychange"));
    expect(n).toBe(0);
  });

  it("stops listening when the page closes", () => {
    const { win, doc } = target();
    let n = 0;
    const stop = onReturn({ win, doc, refresh: () => n++, now: () => 1_000 });
    stop();
    win.dispatchEvent(new Event("focus"));
    doc.dispatchEvent(new Event("visibilitychange"));
    expect(n).toBe(0);
  });

  it("the share list uses it, with no interval", async () => {
    const fs = await import("node:fs");
    const src = fs.readFileSync("src/components/connector/useConnector.ts", "utf8");
    const hook = src.slice(src.indexOf("export function useShares"), src.indexOf("export function useShares") + 1500);
    expect(hook).toMatch(/onReturn\(/);
    expect(hook).not.toMatch(/setInterval|setTimeout/);
  });
});
