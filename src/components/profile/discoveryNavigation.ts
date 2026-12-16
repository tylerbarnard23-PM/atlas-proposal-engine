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

/** A choice button as navigation sees it. A reset clears the recorded answer; a shortcut ("None") replaces a list. */
export interface ChoiceInfo {
  reset: boolean;
  shortcut: boolean;
  pressed: boolean;
  usable: boolean;
}
export interface ChoiceGroupInfo {
  multiple?: boolean;
  buttons: ChoiceInfo[];
}
export type ChoiceAt = { group: number; index: number };

// A group whose reset choice is not pressed belongs to an answered question: every button in it clears or replaces
// that answer, so it is never a destination (Codex review of a2b2028, P2-1).
const resetsAnAnswer = (g: ChoiceGroupInfo) => g.buttons.some((b) => b.reset && !b.pressed);
// A group with an answer chosen (a pressed choice other than the reset) needs nothing.
const answered = (g: ChoiceGroupInfo) => g.buttons.some((b) => b.pressed && !b.reset);

/**
 * The first single-choice group still missing its answer, and the first real answer in it: never a reset, never a
 * shortcut. For a question not discussed yet whose answer is itself a choice (a level), that choice comes before any
 * detail field (P2-2: the risk level before its rationale).
 */
export function missingChoice(groups: ChoiceGroupInfo[]): ChoiceAt | null {
  for (const [gi, g] of groups.entries()) {
    if (g.multiple || answered(g) || resetsAnAnswer(g)) continue;
    const index = g.buttons.findIndex((b) => !b.reset && !b.shortcut && !b.pressed && b.usable);
    if (index >= 0) return { group: gi, index };
  }
  return null;
}

/** When no choice or field is missing: the first unchosen choice outside an answered question's reset group, never a reset. */
export function fallbackChoice(groups: ChoiceGroupInfo[]): ChoiceAt | null {
  for (const [gi, g] of groups.entries()) {
    if (resetsAnAnswer(g)) continue;
    const index = g.buttons.findIndex((b) => !b.reset && !b.pressed && b.usable);
    if (index >= 0) return { group: gi, index };
  }
  return null;
}

/** The control that resolves an item: the named field, else the first missing choice, else the first empty field. */
export function resolveField(section: HTMLElement, prefix: string, field: string | null): HTMLElement | null {
  const usable = (el: Element | null): el is HTMLElement => !!el && !(el as HTMLButtonElement).disabled && (el as HTMLElement).offsetParent !== null;
  if (field) {
    const el = section.ownerDocument.getElementById(`${prefix}-${field}`);
    if (usable(el)) return el;
  }
  const invalid = section.querySelector('[aria-invalid="true"]');
  if (usable(invalid)) return invalid;
  const groups = [...section.querySelectorAll<HTMLElement>('[role="group"]')].map((g) => {
    const buttons = [...g.querySelectorAll<HTMLButtonElement>("button")];
    const info: ChoiceGroupInfo = {
      multiple: g.hasAttribute("data-multiple"),
      buttons: buttons.map((b) => ({
        reset: b.hasAttribute("data-reset"),
        shortcut: b.hasAttribute("data-shortcut"),
        pressed: b.getAttribute("aria-pressed") === "true",
        usable: usable(b),
      })),
    };
    return { buttons, info };
  });
  const at = (c: ChoiceAt | null) => (c ? groups[c.group].buttons[c.index] : null);
  // A missing answer that is a choice (a behaviour answer, a position's intent, an unassessed level).
  const choice = at(missingChoice(groups.map((g) => g.info)));
  if (choice) return choice;
  for (const el of section.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>("input:not([type=hidden]), select, textarea")) {
    if (!el.value && usable(el)) return el;
  }
  // Nothing missing to type: the first remaining real choice ("None" for a list not discussed yet), never a reset.
  return at(fallbackChoice(groups.map((g) => g.info)));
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
