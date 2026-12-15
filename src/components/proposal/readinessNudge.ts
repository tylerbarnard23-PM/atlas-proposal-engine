"use client";

import * as React from "react";

// "Show me what's left": fired when someone tries a locked action (e.g. the
// final PDF button). The readiness panel and the side-menu pages that hold
// required items are highlighted briefly so the eye goes to where the work is.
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
