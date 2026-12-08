// Proposal delivery (docs/roadmap/PROPOSAL_DELIVERY.md): the client document's layout. A version approved from this
// change on freezes this marker in its inputs: its client PDF opens with Your Proposal, and its Reviewed Package,
// compliance checklist and approval note are in the advisor record instead. A version without it reprints exactly as
// it was approved, as the client brief and the accounts wording markers do.
export const DELIVERY_LAYOUT = "client-story-v1" as const;
export type DeliveryLayout = typeof DELIVERY_LAYOUT;
