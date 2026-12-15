// Multiple clients and Claude shares (docs/roadmap/MULTI_CLIENT_MANAGEMENT.md 4.3). A share records the client it was
// made from (share-scoped when masked). A review link opens that client's engagement, never the one bound in the tab.

import { maskId } from "@/copilot/connectorInputs";
import { liveEntries, type Registry } from "./engagements";

export type ReviewLinkRoute = { kind: "here" } | { kind: "open"; engagementId: string } | { kind: "absent" };

/** Does a share's (possibly masked) client ID name this local client? */
export const shareNamesClient = (share: { clientId: string; shareSalt?: string }, localClientId: string) =>
  (share.shareSalt ? maskId(share.shareSalt, "client", localClientId) : localClientId) === share.clientId;

/**
 * Where a review link for this share belongs: here (the bound client), another live engagement in this browser (opened
 * by a full page load), or nowhere here (deleted, or made in another browser): then nothing is loaded.
 */
export function reviewLinkRoute(reg: Registry | null, share: { clientId: string; shareSalt?: string }, here: { clientId: string; engagementId: string | null }): ReviewLinkRoute {
  if (shareNamesClient(share, here.clientId)) return { kind: "here" };
  const other = reg ? liveEntries(reg).find((e) => e.id !== here.engagementId && shareNamesClient(share, e.clientId)) : undefined;
  return other ? { kind: "open", engagementId: other.id } : { kind: "absent" };
}
