"use client";

import * as React from "react";

// "Show me what's left": fired when someone tries a locked action (Approve
// version, or the PDF tab's final PDF link). The stages that hold required
// items, and the readiness list when it is on screen, are highlighted briefly
// so the eye goes to where the work is. Final usability task 7: the one full
// list is on Deliver › Approve & present; the PDF tab's link opens it there
// (at #readiness, which the stage focuses and outlines) as it nudges.
export const READINESS_NUDGE_EVENT = "atlas:readiness-nudge";

export function nudgeReadiness() {
  window.dispatchEvent(new Event(READINESS_NUDGE_EVENT));
}

export function useReadinessNudge(durationMs = 3500): boolean {
  const [active, setActive] = React.useState(false);
  React.useEffect(() => {
    let t: ReturnType<typeof setTimeout> | undefined;
    const on = () => {
      setActive(true);
      clearTimeout(t);
      t = setTimeout(() => setActive(false), durationMs);
    };
    window.addEventListener(READINESS_NUDGE_EVENT, on);
    return () => {
      window.removeEventListener(READINESS_NUDGE_EVENT, on);
      clearTimeout(t);
    };
  }, [durationMs]);
  return active;
}
