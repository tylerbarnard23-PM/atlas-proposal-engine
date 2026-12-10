"use client";

import * as React from "react";
import type { ProtoState, TimelineKind } from "@/prototype/store";
import { clock } from "./ui";

// The sharing timeline: what was sent, what Stratovell saved, what Claude read and what it returned, in order. It is
// written by the same store actions that move the status, so the two can't disagree.

const TONE: Partial<Record<TimelineKind, string>> = {
  failed: "var(--brick)",
  unconfirmed: "var(--amber)",
  blocked: "var(--amber)",
  refused: "var(--brick)",
  saved: "var(--pine)",
  deduplicated: "var(--pine)",
  read: "var(--navy)",
  decision: "var(--navy)",
  question: "var(--navy)",
  version: "var(--pine)",
  generated: "var(--pine)",
};

export default function Timeline({ s, limit }: { s: ProtoState; limit?: number }) {
  const events = limit ? s.timeline.slice(-limit) : s.timeline;
  if (!events.length) return <p className="text-[13px] muted">Nothing shared yet.</p>;
  return (
    <ol className="flex flex-col gap-2" data-testid="timeline">
      {events.map((e) => (
        <li key={e.id} className="grid grid-cols-[10px_1fr_auto] items-baseline gap-2 text-[13px]">
          <span className="h-[7px] w-[7px] rounded-full" style={{ background: TONE[e.kind] ?? "var(--slate-2)" }} aria-hidden />
          <span>{e.text}</span>
          <span className="num faint">{clock(e.at)}</span>
        </li>
      ))}
    </ol>
  );
}
