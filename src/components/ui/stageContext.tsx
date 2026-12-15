"use client";

import * as React from "react";
import { ChevronRight } from "lucide-react";

// Task 3: a page shown as a section of an engagement stage. The stage already says where the advisor is (stage rail,
// section tabs) and what to do next (the next step), so the page's eyebrow is dropped and its lead paragraph waits
// behind "More about this". Pages opened anywhere else are unchanged.
export const InStage = React.createContext(false);

/**
 * Task 7: a page shown as one part of a screen that already has its heading (the Proposal screen's Review step). Its
 * page header keeps only its actions; the screen's own heading and status say where the advisor is.
 */
export const Embedded = React.createContext(false);

export function HeaderEyebrow({ children }: { children: React.ReactNode }) {
  if (React.useContext(InStage)) return null;
  return <div className="text-2xs font-medium tracking-widest uppercase text-gold-500 mb-1">{children}</div>;
}

export function HeaderLead({ children }: { children: React.ReactNode }) {
  if (!React.useContext(InStage)) return <p className="text-sm text-ink-500 mt-1.5 max-w-3xl">{children}</p>;
  return (
    <details className="group/lead mt-1.5 max-w-3xl" data-testid="page-lead">
      <summary className="inline-flex cursor-pointer list-none items-center gap-1 text-[13px] text-ink-500 hover:text-ink-900">
        <ChevronRight className="h-3.5 w-3.5 transition-transform group-open/lead:rotate-90" aria-hidden />
        More about this
      </summary>
      <p className="mt-1 text-sm text-ink-500">{children}</p>
    </details>
  );
}
