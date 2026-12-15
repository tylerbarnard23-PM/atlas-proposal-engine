"use client";

import * as React from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import type { DiscoveryQuestionId } from "@/domain/types";

// Discovery guidance (docs/roadmap/DISCOVERY_GUIDANCE.md): which view of the questionnaire is open, and moving the
// advisor to the exact field that resolves an item. The view lives in the address (?discovery=guided&q=…), so a reload,
// the back button or a link from the next step keeps it; answers themselves are saved by the store as they are typed.

export type DiscoveryMode = "full" | "guided";

export function useDiscoveryMode() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname() ?? "";
  const mode: DiscoveryMode = params?.get("discovery") === "guided" ? "guided" : "full";
  const current = (params?.get("q") || null) as DiscoveryQuestionId | null;
  const go = React.useCallback(
    (next: DiscoveryMode, q?: DiscoveryQuestionId | null) => {
      const p = new URLSearchParams(typeof window === "undefined" ? "" : window.location.search);
      if (next === "guided") p.set("discovery", "guided");
      else p.delete("discovery");
      if (next === "guided" && q) p.set("q", q);
      else p.delete("q");
      const qs = p.toString();
      router.replace(`${pathname}${qs ? `?${qs}` : ""}${next === "guided" ? "#discovery-guided" : ""}`, { scroll: false });
    },
    [router, pathname],
  );
  return { mode, current, go };
}

const reduced = () => typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/** The control that resolves an item: the named field, else the first missing choice or empty field in the question. */
export function resolveField(section: HTMLElement, prefix: string, field: string | null): HTMLElement | null {
  const usable = (el: Element | null): el is HTMLElement => !!el && !(el as HTMLButtonElement).disabled && (el as HTMLElement).offsetParent !== null;
  if (field) {
    const el = section.ownerDocument.getElementById(`${prefix}-${field}`);
    if (usable(el)) return el;
  }
  const invalid = section.querySelector('[aria-invalid="true"]');
  if (usable(invalid)) return invalid;
  // A single-choice group with nothing chosen (a behaviour answer, a position's intent): its first choice.
  for (const g of section.querySelectorAll<HTMLElement>('[role="group"]:not([data-multiple])')) {
    if (g.querySelector('[aria-pressed="true"]')) continue;
    const b = g.querySelector("button");
    if (usable(b)) return b;
  }
  for (const el of section.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>("input:not([type=hidden]), select, textarea")) {
    if (!el.value && usable(el)) return el;
  }
  // A question not discussed yet: the first real answer in its first group, not "Not discussed yet".
  for (const g of section.querySelectorAll<HTMLElement>('[role="group"]')) {
    const b = g.querySelector<HTMLButtonElement>('button[aria-pressed="false"]');
    if (usable(b)) return b;
  }
  return null;
}

/** Scrolls to a question, rings it briefly and focuses the control that resolves it, once it has rendered. */
export function focusQuestion(q: DiscoveryQuestionId, field: string | null, prefix = "dq", attempts = 40) {
  if (typeof document === "undefined") return;
  const section = document.querySelector<HTMLElement>(`section[data-question="${q}"][data-prefix="${prefix}"]`);
  if (!section || section.offsetParent === null) {
    if (attempts > 0) window.setTimeout(() => focusQuestion(q, field, prefix, attempts - 1), 50);
    return;
  }
  const target = resolveField(section, prefix, field);
  section.scrollIntoView({ behavior: reduced() ? "auto" : "smooth", block: "start" });
  if (!target && !section.hasAttribute("tabindex")) section.setAttribute("tabindex", "-1");
  (target ?? section).focus({ preventScroll: true });
  section.dataset.highlight = "true";
  window.setTimeout(() => delete section.dataset.highlight, 2400);
}
