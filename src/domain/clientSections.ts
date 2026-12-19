// Final usability task 8 (docs/roadmap/FINAL_USABILITY.md): the client PDF's section choice. A version approved from this
// change on freezes this marker in its inputs: its client PDF leaves out cross-border, manual-value and tax-loss
// harvesting content when recorded evidence shows it doesn't apply (engines/pdfDocuments). A version without it reprints
// its full section set exactly as it was approved, as the other layout markers do. The advisor record never reads it.
export const CLIENT_SECTIONS = "applicable-v1" as const;
export type ClientSections = typeof CLIENT_SECTIONS;
