// Task 3: four-stage navigation. The engagement is worked in four stages, each one screen with a few sections that
// render today's pages unchanged. Every replaced page keeps its address: next.config.ts redirects it here, with the
// query passed through untouched (Claude review links carry ?share= and ?update=) and the #anchor kept by the browser.
// next.config.ts imports this file, so it uses relative imports only.

export type Stage = "client" | "portfolio" | "proposal" | "deliver";

export const STAGES: { id: Stage; label: string }[] = [
  { id: "client", label: "Client" },
  { id: "portfolio", label: "Portfolio" },
  { id: "proposal", label: "Proposal" },
  { id: "deliver", label: "Deliver" },
];

/**
 * Each stage's sections, in order. The first opens when the stage is chosen. `legacy` is the page it renders.
 * `tab: false` is a detail page reached from its stage, not a tab. Task 7: Proposal is one screen (an empty id), with
 * the allocation desk as its detail page.
 */
export const STAGE_SECTIONS: Record<Stage, { id: string; label: string; legacy: string; tab?: false }[]> = {
  client: [
    { id: "goals", label: "Goals", legacy: "/client-objectives" },
    { id: "profile", label: "Profile", legacy: "/client-profile" },
  ],
  portfolio: [
    { id: "accounts", label: "Accounts", legacy: "/accounts-assets" },
    { id: "statements", label: "Statements", legacy: "/import-center" },
    { id: "workbench", label: "Statement check", legacy: "/statement-workbench" },
    { id: "exposure", label: "Exposure", legacy: "/exposure" },
  ],
  proposal: [
    { id: "", label: "Proposal", legacy: "/copilot" },
    { id: "allocation", label: "Allocation desk", legacy: "/allocation-desk", tab: false },
  ],
  deliver: [
    { id: "review", label: "Approve & present", legacy: "/review" },
    { id: "documents", label: "PDF", legacy: "/pdf-preview" },
    { id: "contents", label: "Contents", legacy: "/proposal-builder" },
  ],
};

/** Supporting navigation: the firm's settings, outside the engagement. */
export const FIRM_PAGES: { href: string; label: string }[] = [
  { href: "/firm-branding", label: "Firm & Branding" },
  { href: "/assumptions-disclosures", label: "Disclosures" },
  { href: "/market-data", label: "Exchange rates" },
  { href: "/settings", label: "Settings" },
];

export const HOME = "/clients";
/** One engagement's overview (it was the home before multiple clients); reached from a client's row. */
export const ENGAGEMENT_OVERVIEW = "/dashboard";

type Target = { stage: Stage; section: string; query?: string };

/** Every replaced address, and where it now opens. `query` is added before the visitor's own query. */
export const LEGACY_ROUTES: Record<string, Target> = {
  ...Object.fromEntries(
    (Object.keys(STAGE_SECTIONS) as Stage[]).flatMap((stage) => STAGE_SECTIONS[stage].map((s) => [s.legacy, { stage, section: s.id }])),
  ),
  // Task 7: the recommendations open at the Proposal screen's review step.
  "/recommendations": { stage: "proposal", section: "", query: "step=review" },
  // Portfolio checks (PR #110's /insights) open on the Proposal screen; Task 9 replaced the page that redirected twice.
  "/insights": { stage: "proposal", section: "", query: "view=checks" },
  // #123: Use in Claude moved to Stratovell AI; its two addresses go straight to the Proposal screen.
  "/use-in-claude": { stage: "proposal", section: "" },
  "/use-in-claude/share": { stage: "proposal", section: "", query: "update=1" },
  // Task 3's Proposal tabs, folded into the one Proposal screen by Task 7.
  "/engagement/proposal/claude": { stage: "proposal", section: "" },
  "/engagement/proposal/recommendations": { stage: "proposal", section: "", query: "step=review" },
};

export function sectionHref(stage: Stage, section?: string): string {
  const id = section ?? STAGE_SECTIONS[stage][0].id;
  return id ? `/engagement/${stage}/${id}` : `/engagement/${stage}`;
}

/** Where an address opens now: a replaced page's stage section with the same query, or the address unchanged. */
export function legacyTarget(path: string, search: string): string {
  const t = LEGACY_ROUTES[path];
  const own = search.replace(/^\?/, "");
  if (!t) return own ? `${path}?${own}` : path;
  const query = [t.query, own].filter(Boolean).join("&");
  return query ? `${sectionHref(t.stage, t.section)}?${query}` : sectionHref(t.stage, t.section);
}

/** A link written for an old page (path, query and #anchor), pointed at its stage. */
export function stageHref(href: string): string {
  const m = /^([^?#]*)(\?[^#]*)?(#.*)?$/.exec(href);
  if (!m) return href;
  return legacyTarget(m[1], m[2] ?? "") + (m[3] ?? "");
}

/** The stage and section an address shows, if any. Statement-first onboarding belongs to Portfolio, then Client. */
export function stageOfPath(pathname: string): { stage: Stage; section: string } | null {
  if (pathname === "/onboarding") return { stage: "portfolio", section: "statements" };
  if (pathname === "/onboarding/goals") return { stage: "client", section: "goals" };
  const m = /^\/engagement\/([^/]+)(?:\/([^/]+))?\/?$/.exec(pathname);
  if (!m || !(m[1] in STAGE_SECTIONS)) return null;
  const stage = m[1] as Stage;
  const section = m[2] ?? STAGE_SECTIONS[stage][0].id;
  return STAGE_SECTIONS[stage].some((s) => s.id === section) ? { stage, section } : null;
}

/** next.config.ts redirects: temporary, so a later change of address is never cached by a browser. */
export function legacyRedirects(): { source: string; destination: string; permanent: false }[] {
  return Object.keys(LEGACY_ROUTES).map((source) => ({ source, destination: legacyTarget(source, ""), permanent: false as const }));
}
