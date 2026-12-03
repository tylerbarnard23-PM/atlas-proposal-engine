"use client";

import * as React from "react";
import { SAMPLE_MODE } from "@/store/useStore";
import { inSample } from "@/engines/sampleSession";

/**
 * #123: whether this tab is in the fictional sample (null until mounted, so the server and first paint agree).
 * `leftElsewhere`: the advisor left the sample in another tab; this tab still saves only to the sample until reloaded.
 */
export function useSampleMode(): { sample: boolean; leftElsewhere: boolean } | null {
  const [mode, setMode] = React.useState<{ sample: boolean; leftElsewhere: boolean } | null>(null);
  React.useEffect(() => {
    const read = () => {
      let flag = SAMPLE_MODE;
      try {
        flag = inSample(window.localStorage);
      } catch {
        /* keep the tab's own mode */
      }
      setMode({ sample: SAMPLE_MODE, leftElsewhere: SAMPLE_MODE && !flag });
    };
    read();
    window.addEventListener("storage", read);
    window.addEventListener("focus", read);
    return () => {
      window.removeEventListener("storage", read);
      window.removeEventListener("focus", read);
    };
  }, []);
  return mode;
}

/**
 * Starting a new client, resetting or restoring a backup is the advisor's own work, done outside the sample. In the
 * sample, offer to leave it first; returns true when the action must not run here.
 */
export function leaveSampleFirst(action: string): boolean {
  if (!SAMPLE_MODE) return false;
  if (window.confirm(`You're in the fictional sample. ${action} is for your own work, outside the sample.\n\nLeave the sample now?`)) window.location.assign("/sample/return");
  return true;
}
