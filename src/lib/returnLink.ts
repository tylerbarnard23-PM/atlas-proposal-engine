// Final usability task 6 (docs/roadmap/FINAL_USABILITY.md): the Firm page's "Back to" bar. A link into the Firm page from
// an engagement screen carries `return` (that screen's path) and `for` (the tab's binding). The bar returns only to a
// same-origin path, and only into the engagement the link was made in; otherwise it offers the clients home. Nothing is
// persisted: both values live in the address.

import type { Binding } from "@/engines/engagements";
import { FIRM_PAGES, HOME, STAGE_SECTIONS, stageOfPath } from "./legacyRoutes";

export const FIRM_PAGE = "/firm-branding";

/** A tab's binding as one word: its engagement ID, or "sample" / "legacy" (a browser with no engagements yet). */
export function bindingToken(b: Binding): string {
  return b.kind === "engagement" ? b.engagementId : b.kind;
}

// A path in this app: one leading slash (never "//"), then only URL path and query characters. No backslash,
// whitespace, control character or "#", so no absolute, protocol-relative or script URL gets through.
const SAME_ORIGIN_PATH = /^\/(?![/\\])[\w\-/?=&%.+~:,]*$/;
const pathOf = (href: string) => href.split(/[?#]/)[0];

/**
 * Where the bar may return: the path when it is a same-origin path made in the engagement this tab shows (`boundTo`
 * equals `active`), or the clients home (which belongs to no engagement); null otherwise, including the Firm page itself.
 */
export function safeReturnPath(param: string | null | undefined, boundTo: string | null | undefined, active: string): string | null {
  if (typeof param !== "string" || !SAME_ORIGIN_PATH.test(param)) return null;
  const path = pathOf(param);
  if (path === FIRM_PAGE) return null;
  if (path === HOME) return param;
  return boundTo && boundTo === active ? param : null;
}

/** A link into the Firm page made on `here`, in the tab bound to `binding`; any other link is returned unchanged. */
export function withReturn(href: string, here: string, binding: string): string {
  if (pathOf(href) !== FIRM_PAGE || !safeReturnPath(here, binding, binding)) return href;
  const hash = href.indexOf("#");
  const base = hash < 0 ? href : href.slice(0, hash);
  const frag = hash < 0 ? "" : href.slice(hash);
  return `${base}${base.includes("?") ? "&" : "?"}return=${encodeURIComponent(here)}&for=${encodeURIComponent(binding)}${frag}`;
}

/** The bar's link and words for a safe return path. */
export function returnTarget(path: string): { href: string; label: string } {
  const p = pathOf(path);
  if (p === HOME) return { href: path, label: "Back to clients" };
  if (p === "/dashboard") return { href: path, label: "Back to the engagement overview" };
  const at = stageOfPath(p);
  if (at) {
    const section = STAGE_SECTIONS[at.stage].find((s) => s.id === at.section);
    // Statement-first onboarding: the firm is set up before the first statement, so the bar continues there.
    return { href: path, label: `${p === "/onboarding" ? "Continue" : "Back"} to ${section?.label ?? "the engagement"}` };
  }
  const firm = FIRM_PAGES.find((f) => f.href === p);
  return { href: path, label: firm ? `Back to ${firm.label}` : "Back" };
}
