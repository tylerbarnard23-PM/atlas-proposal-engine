import { FIRM_PAGES, STAGE_SECTIONS, stageOfPath } from "./legacyRoutes";

// Task 7, review of #148: what the next step's button does. Another page: open it. This page, but the item needs a
// query the address doesn't have (Accounts and ?review=1): update the address in place so the page opens the item,
// then focus it. This page as it is: focus the item's anchor, or the heading when it has none.

export interface StepTarget {
  mode: "open" | "update" | "focus";
  href: string;
  anchor: string | null;
  button: string;
}

/** What the next step's button opens, in the advisor's words: a section, a Firm page or the statement upload. */
export function placeOf(path: string): string {
  if (path === "/onboarding") return "Statements";
  if (path.startsWith("/meeting/")) return "meeting view";
  const at = stageOfPath(path);
  if (at) return STAGE_SECTIONS[at.stage].find((s) => s.id === at.section)!.label;
  return FIRM_PAGES.find((p) => p.href === path)?.label ?? "page";
}

export function stepTarget(here: { pathname: string; search: string }, href: string): StepTarget {
  const m = /^([^?#]*)(?:\?([^#]*))?(?:#(.*))?$/.exec(href)!;
  const [path, query = "", hash] = [m[1], m[2], m[3]];
  const anchor = hash || null;
  if (path !== here.pathname) return { mode: "open", href, anchor, button: `Open ${placeOf(path)}` };
  const now = new URLSearchParams(here.search);
  const wanted = [...new URLSearchParams(query)];
  const same = wanted.every(([k, v]) => now.get(k) === v);
  return { mode: same ? "focus" : "update", href, anchor, button: "Show me" };
}

// Discovery guidance: query keys that choose a whole view of a page rather than an item on it. When the address
// already shows the view an action opens, that view carries its own primary action (Confirm & next), so the next-step
// bar keeps its label and drops its button.
const VIEW_KEYS = ["discovery"];

export function viewAlreadyOpen(here: { pathname: string; search: string }, href: string): boolean {
  const m = /^([^?#]*)(?:\?([^#]*))?/.exec(href)!;
  if (m[1] !== here.pathname) return false;
  const now = new URLSearchParams(here.search);
  const views = [...new URLSearchParams(m[2] ?? "")].filter(([k]) => VIEW_KEYS.includes(k));
  return views.length > 0 && views.every(([k, v]) => now.get(k) === v);
}
