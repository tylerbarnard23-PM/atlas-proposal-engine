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
 * Fix round 1: the query keys a return keeps, so Back lands on the same step. They choose a view of a page, never act:
 * `discovery` (the guided questionnaire; nextStepTarget's VIEW_KEYS), `step` and `view` (the Proposal screen's step and
 * Portfolio checks), `review` (Accounts' value review) and `share` (the review card of this engagement's share; the
 * binding below keeps it to the engagement it came from). Everything else (`e`, `q`, `update`, notices, `return`, `for`)
 * is dropped.
 */
export const RETURN_VIEW_KEYS = ["discovery", "step", "view", "review", "share"] as const;

const keptQuery = (search: string) => {
  const kept = new URLSearchParams();
  for (const [k, v] of new URLSearchParams(search)) if ((RETURN_VIEW_KEYS as readonly string[]).includes(k)) kept.append(k, v);
  const q = kept.toString();
  return q ? `?${q}` : "";
};

/** The return value for this screen: its path and only its view keys. */
export function returnHere(pathname: string, search: string): string {
  return `${pathname}${keptQuery(search)}`;
}

// Resolved against a placeholder origin only to normalise the path ("%2e%2e" segments) and confirm it stays on it.
const PLACEHOLDER = "http://same-origin.invalid";

/**
 * Where the bar may return: the path (resolved, with only its view keys) when it is a same-origin path made in the
 * engagement this tab shows (`boundTo` equals `active`), or the clients home (which belongs to no engagement); null
 * otherwise, including the Firm page itself. The whole value is checked before anything is kept.
 */
export function safeReturnPath(param: string | null | undefined, boundTo: string | null | undefined, active: string): string | null {
  if (typeof param !== "string" || !SAME_ORIGIN_PATH.test(param)) return null;
  let url: URL;
  try {
    url = new URL(param, PLACEHOLDER);
  } catch {
    return null;
  }
  if (url.origin !== PLACEHOLDER || !url.pathname.startsWith("/") || url.pathname.startsWith("//")) return null;
  const path = url.pathname;
  if (path === FIRM_PAGE) return null;
  if (path === HOME) return HOME;
  return boundTo && boundTo === active ? `${path}${keptQuery(url.search)}` : null;
}

/** A link into the Firm page made on `here`, in the tab bound to `binding`; any other link is returned unchanged. */
export function withReturn(href: string, here: string, binding: string): string {
  const back = pathOf(href) === FIRM_PAGE ? safeReturnPath(here, binding, binding) : null;
  if (!back) return href;
  const hash = href.indexOf("#");
  const base = hash < 0 ? href : href.slice(0, hash);
  const frag = hash < 0 ? "" : href.slice(hash);
  return `${base}${base.includes("?") ? "&" : "?"}return=${encodeURIComponent(back)}&for=${encodeURIComponent(binding)}${frag}`;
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
