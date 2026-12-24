// UI polish PR 3 (docs/roadmap/UI_POLISH_PR3_CLIENT_PDF_LANGUAGE.md): the client PDF's wording. A version approved from
// this change on freezes this marker in its inputs: its client PDF prints no advisor- or AI-workflow wording, a trade
// group's rationale once, no "no cash moves" boilerplate, and its trades' cash apart from a planned withdrawal
// (engines/clientWording). A version without it reprints its words exactly as approved, as the other layout markers do.
// The advisor record never reads it.
export const CLIENT_WORDING = "plain-v1" as const;
export type ClientWording = typeof CLIENT_WORDING;
