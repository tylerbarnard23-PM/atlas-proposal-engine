// PR 7 (docs/roadmap/RECOMMENDATION_EXPERIENCE.md): the documents' evidence layout. A version approved from PR 7 on
// freezes this marker in its inputs: its advisor record adds Claude's Reasoning and Evidence and an Exposure page, and its
// client PDF's Your Proposal states the approved strategy in plain language. A version without it reprints as approved.
export const RECORD_LAYOUT = "evidence-v1" as const;
export type RecordLayout = typeof RECORD_LAYOUT;
